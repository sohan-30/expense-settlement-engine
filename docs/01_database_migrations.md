# Database Migration Strategy — Expense Settlement Engine
**Status:** Pending SQL Generation Approval  
**Version:** 3 (Post Architecture Review)

---

## 1. Pre-Approved Decisions (Do Not Re-Propose)

The following were resolved in a prior architecture review and have already been manually applied:

| Decision | Status |
|---|---|
| All Foreign Keys use `BIGINT` instead of `BIGSERIAL` | ✅ Applied |
| `settlements.created_by` correctly references `users(id)` | ✅ Applied |
| Migration Philosophy added to `coding_standards.md` | ✅ Applied |
| `memberships.added_by` column **rejected** (see §3) | ✅ Closed |

---

## 2. Dependency Graph

The schema forms a clean Directed Acyclic Graph (DAG) with `users` as the singular root entity. There are zero circular dependencies.

```mermaid
graph TD
    U[users] --> G[groups]
    U --> M[memberships]
    G --> M
    U --> E[expenses]
    G --> E
    E --> ES[expense_splits]
    U --> ES
    U --> S[settlements]
    G --> S
    U --> I[idempotency_keys]
```

**Reading the graph:**
An arrow `A --> B` means "B holds a foreign key that references A". B cannot be created before A.

---

## 3. Architecture Decision: `memberships.added_by` — REJECTED

**Decision:** The `added_by` column will **not** be added to the `memberships` table.

**Engineering Reasoning:**

The architecture document's domain description mentioned tracking "who added the member". However, after review, the following facts are conclusive:

1. **No query requires it.** No read endpoint in the API spec (`GET /groups/:groupId/members`) returns or filters by the person who added a member. A column that is never read is dead weight.
2. **No business invariant depends on it.** The RBAC permission matrix (`OWNER/ADMIN/MEMBER`) only requires knowing a member's *current role*, not the *history of who granted it*.
3. **Maintenance cost is non-zero.** Every additional `NOT NULL` column (or nullable column) in a junction table widens every row, adds a required parameter to every insert, and creates a future migration burden when requirements change.
4. **Timeline constraint.** One-week implementation window demands a minimal, correct schema — not a maximally annotated one. YAGNI (You Aren't Gonna Need It) applies strictly here.

**Rule established:** No column is added unless a concrete query or business invariant in the approved API spec demands it.

---

## 4. Migration Execution Order

**Naming Convention:** `NNN_action_target.sql` (e.g., `001_create_users.sql`)

Each migration has exactly one responsibility. Migrations are immutable once committed to version control.

| File | Responsibility | Phase |
|---|---|---|
| `001_create_users.sql` | Create `users` table (PK, columns, CHECK constraints) | Table Creation |
| `002_create_groups.sql` | Create `groups` table (PK, columns, CHECK constraints) | Table Creation |
| `003_create_memberships.sql` | Create `memberships` table (composite PK, role ENUM check) | Table Creation |
| `004_create_expenses.sql` | Create `expenses` table (PK, `amount_paise > 0`, split_type check) | Table Creation |
| `005_create_expense_splits.sql` | Create `expense_splits` table (PK, `share_paise >= 0`) | Table Creation |
| `006_create_settlements.sql` | Create `settlements` table (PK, `amount_paise > 0`) | Table Creation |
| `007_create_idempotency_keys.sql` | Create `idempotency_keys` table (PK, status check, UNIQUE key) | Table Creation |
| `008_add_foreign_keys.sql` | Add ALL foreign key constraints across all tables | Constraints |
| `009_add_indexes.sql` | Add ALL performance indexes | Performance |

**Why this ordering was chosen:**

- **001–007 (Tables First, No FKs):** Since all tables are created before any foreign key is declared, there is no dependency ordering problem during table creation. Migration `004_create_expenses.sql` can be written and reviewed in isolation, without needing to worry about whether `users` or `groups` exist yet in the migration runner's context.
- **008 (FKs in dedicated migration):** See §5.
- **009 (Indexes last):** Indexes depend on tables and implicitly on constraints. Creating them last is the only correct position in the dependency chain. Also, empty tables at schema-creation time means indexes are built on zero rows — the cheapest possible moment.

---

## 5. Architecture Decision: Foreign Keys in Dedicated Migration

**Decision:** Foreign Key constraints are **NOT** defined inline inside `CREATE TABLE` statements. They live exclusively in `008_add_foreign_keys.sql`.

**Engineering Reasoning:**

PostgreSQL fully supports inline `REFERENCES` clauses. We are explicitly choosing not to use them. The reasons are:

1. **Separation of concerns.** A table creation migration answers: *"What is this entity's structure?"*. A foreign key migration answers: *"How are entities related?"*. These are different architectural questions and deserve separate files.
2. **Easier review.** During a PR review, `008_add_foreign_keys.sql` becomes the single authoritative document showing every cross-table relationship in the system. No reviewer needs to scan seven files to understand the full relational model.
3. **Cleaner rollback.** To tear down the entire schema, the rollback sequence (`DROP INDEX` → `DROP FK` → `DROP TABLE`) can be executed as three independent, atomic steps. Each step is safe because there are no inline FKs to create ordering conflicts among table drops.
4. **Easier future schema evolution.** When a new table is added in a future migration, adding its FK to the existing `008` equivalent (or a new `010_add_fk_new_table.sql`) is clean and traceable. Inline FKs would require modifying an existing, immutable migration file — a violation of the immutability principle.
5. **Debugging.** If a FK constraint fails during a schema rebuild, the error is isolated to a single file, not buried inside one of seven table creation files.
6. **Parallel development.** Teams can work on table definitions independently while relationships are finalized separately. This mirrors how large engineering teams operate — structure and relationships are distinct conversations.

---

## 6. Index Strategy

**Principle:** Every index must be justified by a concrete, identified query pattern from the approved API specification. Speculative indexes are prohibited.

### Approved Indexes

#### `memberships(group_id, user_id)` — UNIQUE Constraint (backed by B-tree index)
- **Query:** Authorization middleware: `SELECT role FROM memberships WHERE group_id = $1 AND user_id = $2`
- **Justification:** This is the single most-executed query in the entire system. Every API request to a group resource runs this exact lookup to verify membership and retrieve the user's role. Architecturally this is a **UNIQUE constraint** — its purpose is relational integrity. PostgreSQL automatically creates a B-tree index to enforce it, which we get as a performance benefit, but the constraint is primary.

#### `memberships(group_id)`
- **Query:** `GET /groups/:groupId/members` — List all members of a group.
- **Justification:** Partial scan of the composite index above is possible, but a dedicated index on `group_id` alone is required for scans that list all members without a known `user_id`.

#### `memberships(user_id)`
- **Query:** `GET /users/me/groups` — List all groups a user belongs to.
- **Justification:** The user dashboard query scans memberships by `user_id`. Without this index, this query performs a sequential scan of the entire `memberships` table.

#### `expenses(group_id, created_at DESC)`
- **Query:** `GET /groups/:groupId/expenses` — Paginated expense timeline.
- **Justification:** The expense timeline is always scoped to a group and sorted newest-first. This composite index allows PostgreSQL to satisfy both the `WHERE group_id = $1` filter and the `ORDER BY created_at DESC` sort using a single index scan with zero additional sort step.

#### `expense_splits(expense_id)`
- **Query:** `GET /groups/:groupId/expenses/:expenseId` — Fetch a single expense with its splits.
- **Justification:** When displaying a specific expense's detail page, the system fetches all splits belonging to that expense. Without this index, every split lookup performs a sequential scan of the entire `expense_splits` table.

#### `expense_splits(user_id)`
- **Query:** Balance computation engine and audit queries.
- **Justification:** Supports efficient retrieval of all split records involving a particular member during balance aggregation and auditing. The balance engine traverses expenses top-down (`Group → Expenses → Splits → Net`), not by filtering per-user; but audit paths and future tooling query splits by member directly.

#### `settlements(group_id, created_at DESC)`
- **Query:** `GET /groups/:groupId/settlements` — Paginated settlement timeline.
- **Justification:** Same reasoning as `expenses(group_id, created_at DESC)`. Settlement history is always group-scoped and sorted newest-first.

#### `idempotency_keys(expires_at)`
- **Query:** Background cleanup job — `DELETE FROM idempotency_keys WHERE expires_at < now()`.
- **Justification:** Without this index, the cleanup job performs a full sequential scan of the `idempotency_keys` table on every run. Under production load, this table can grow to millions of rows.

### Intentionally Excluded Indexes

#### `expenses(paid_by)` — NOT ADDED
- **Reasoning:** No approved API endpoint queries expenses by `paid_by` in isolation. The balance computation engine reads all expense splits for a group, not filtered by who paid. Adding this index would be speculative and would slow down every `INSERT INTO expenses` operation.

#### `settlements(to_user)` and `settlements(from_user)` — NOT ADDED
- **Reasoning:** No approved API endpoint queries settlements by individual user. The balance computation reads all settlements scoped to a `group_id`, which is already covered by the approved `settlements(group_id, created_at DESC)` index. Adding per-user indexes would be speculative.

---

## 7. Rollback Strategy

**Rollback Order:**
```
Step 1: Drop Indexes       → 009_add_indexes.sql       (DROP INDEX)
Step 2: Drop Foreign Keys  → 008_add_foreign_keys.sql  (ALTER TABLE DROP CONSTRAINT)
Step 3: Drop Tables        → 007 through 001           (DROP TABLE IF EXISTS)
```

**Engineering Reasoning:**

This three-phase rollback order is the only safe order for the following reasons:

1. **Indexes first.** Rollback mirrors migration order in reverse. Dropping indexes first is the correct inverse of creating them last. It keeps the rollback script consistent with the migration philosophy and makes the teardown sequence self-documenting and auditable.
2. **Foreign Keys second.** This is the critical step. If tables are dropped while foreign key constraints still exist between them, PostgreSQL will refuse the `DROP TABLE` for any referenced table with a `RESTRICT` or `NO ACTION` policy. By dropping all FKs first in a single dedicated step, all tables become independent and can be dropped in any order in Step 3.
3. **Tables last.** Once indexes and FKs are gone, the tables are fully independent. They are dropped in reverse creation order (007 → 001), mirroring the migration order exactly.

This philosophy — **rollback mirrors migration order** — makes the teardown sequence predictable, consistent, and auditable across every environment.

---

## 8. Potential Risks

| Risk | Mitigation |
|---|---|
| `008_add_foreign_keys.sql` fails mid-execution | Wrap the entire file in a single `BEGIN`/`COMMIT` transaction block. All FKs apply atomically or none do. |
| Developer runs migrations out of order | Use a migration runner that tracks executed files (e.g., `db-migrate`, `flyway`, or a custom `schema_migrations` table). |
| Index creation on large production table causes lock | Use `CREATE INDEX CONCURRENTLY` in production for zero-downtime index builds. |
| Schema rebuild fails silently | Every migration runner must verify exit codes. Treat any non-zero exit as a hard failure. |
| **Developer manually executes SQL files instead of using the migration runner** | **Never execute migration SQL manually. Always use the migration framework. Manual execution bypasses tracking, breaks idempotency guarantees, and leaves the schema in an unauditable state.** |

---

## 9. Final Checklist Before SQL Generation

**Data Types**
- [ ] All monetary columns are typed as `BIGINT` (paise). No `DECIMAL`, no `FLOAT`.
- [ ] All `BIGINT` FK columns are explicitly `NOT NULL` unless the relationship is intentionally optional.
- [ ] All timestamps are `TIMESTAMPTZ` with `DEFAULT now()`.

**CHECK Constraints**
- [ ] `expense_splits` CHECK: `share_paise >= 0` (allows zero-share splits in EQUAL splits for penny rounding).
- [ ] `expenses` CHECK: `amount_paise > 0`.
- [ ] `settlements` CHECK: `amount_paise > 0`.
- [ ] `memberships.role` CHECK: `IN ('owner', 'admin', 'member')`.
- [ ] `idempotency_keys.status` CHECK: `IN ('processing', 'completed', 'failed')`.
- [ ] **Cross-row invariant `Σ(share_paise) = amount_paise` is NOT enforced by a CHECK constraint.** SQL CHECK constraints cannot aggregate across multiple rows. This invariant is enforced exclusively in the service layer, inside a transaction that rolls back on violation. Document this explicitly in the service layer code.

**UNIQUE Constraints**
- [ ] `expense_splits` has a UNIQUE constraint on `(expense_id, user_id)` to prevent duplicate split rows.
- [ ] `memberships` has a UNIQUE constraint on `(group_id, user_id)` to prevent duplicate membership rows.
- [ ] `idempotency_keys` has a UNIQUE constraint on `(key)`.

**Foreign Keys**
- [ ] `008_add_foreign_keys.sql` covers every FK relationship shown in the dependency graph.
- [ ] All FK constraints have explicit names (`fk_expense_splits_expense_id`) for clean rollback `DROP CONSTRAINT`.

**Indexes**
- [ ] All indexes are query-driven and match the approved index list in §6 exactly.
- [ ] `009_add_indexes.sql` uses `CREATE INDEX` without `IF NOT EXISTS`. Migrations must fail loudly if the schema is in an unexpected state — silent success masks manual intervention or schema drift.

**Migration Structure**
- [ ] Every migration file is wrapped in `BEGIN;` ... `COMMIT;`. Every migration is atomic by default.
- [ ] Every migration file contains a corresponding `-- rollback:` comment block.

---

**Ready for SQL generation**
