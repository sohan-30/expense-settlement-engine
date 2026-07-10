BEGIN;

-- Migration: 009_add_indexes.sql
-- Responsibility: Create all performance indexes based on concrete query patterns
-- from the approved API specification. No speculative indexes.
-- Indexes are added last because: tables must exist, constraints must be applied,
-- and building on empty tables is the cheapest possible operation.
--
-- Every index is query-driven. The reasoning is documented inline.
--
-- rollback:
--   DROP INDEX idx_memberships_group_id;
--   DROP INDEX idx_memberships_user_id;
--   DROP INDEX idx_expenses_group_id_created_at;
--   DROP INDEX idx_expense_splits_expense_id;
--   DROP INDEX idx_expense_splits_user_id;
--   DROP INDEX idx_settlements_group_id_created_at;
--   DROP INDEX idx_idempotency_keys_expires_at;

-- memberships(group_id)
-- Query: GET /groups/:groupId/members — list all members of a group.
-- The UNIQUE constraint on (group_id, user_id) is enforced by a B-tree index
-- that PostgreSQL manages automatically. This additional index on group_id alone
-- supports scans that list all members without a known user_id.
CREATE INDEX idx_memberships_group_id
    ON memberships (group_id);

-- memberships(user_id)
-- Query: GET /users/me/groups — fetch all groups a user belongs to (dashboard).
-- Without this index, the query performs a sequential scan of the entire table.
CREATE INDEX idx_memberships_user_id
    ON memberships (user_id);

-- expenses(group_id, created_at DESC)
-- Query: GET /groups/:groupId/expenses — paginated expense timeline, newest first.
-- The composite index satisfies both the WHERE group_id = $1 filter and the
-- ORDER BY created_at DESC sort in a single index scan with no additional sort step.
CREATE INDEX idx_expenses_group_id_created_at
    ON expenses (group_id, created_at DESC);

-- expense_splits(expense_id)
-- Query: GET /groups/:groupId/expenses/:expenseId — fetch a specific expense's splits.
-- Without this index, every split detail lookup performs a full table sequential scan.
CREATE INDEX idx_expense_splits_expense_id
    ON expense_splits (expense_id);

-- expense_splits(user_id)
-- Query: Balance computation engine and audit queries.
-- Supports efficient retrieval of all split records involving a particular member
-- during balance aggregation and auditing.
CREATE INDEX idx_expense_splits_user_id
    ON expense_splits (user_id);

-- settlements(group_id, created_at DESC)
-- Query: GET /groups/:groupId/settlements — paginated settlement timeline, newest first.
-- Identical reasoning to expenses(group_id, created_at DESC).
CREATE INDEX idx_settlements_group_id_created_at
    ON settlements (group_id, created_at DESC);

-- idempotency_keys(expires_at)
-- Query: Background cleanup job — DELETE FROM idempotency_keys WHERE expires_at < now().
-- Without this index, the cleanup job performs a full sequential scan on every run.
-- Under production load this table can grow significantly.
CREATE INDEX idx_idempotency_keys_expires_at
    ON idempotency_keys (expires_at);

-- Intentionally excluded indexes (documented for future reviewers):
--
-- expenses(paid_by): No approved endpoint queries expenses by paid_by in isolation.
-- settlements(from_user): Balance computation is group-scoped, not user-scoped.
-- settlements(to_user):   Same reasoning as settlements(from_user).

COMMIT;
