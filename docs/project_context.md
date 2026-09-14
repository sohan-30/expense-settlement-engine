# Expense Settlement Engine — Project Context

## Purpose of this document

This document is the canonical engineering context for the Expense Settlement Engine. It records why every major architectural decision was made, what the current implementation state is, and what future agents or developers must know before modifying the codebase. Consult this document before changing architecture, business logic, schema, or algorithm behaviour. The current source code is always the source of truth; this document is the reasoning behind it.

## Canonical Source Order

When documentation, plans, or previous decisions conflict, use this order:

1. Current source code
2. Current database migrations/schema
3. Current tests/Postman collection
4. Current configuration
5. Current frontend
6. Historical implementation plans
7. Historical interview notes

Historical documents explain why decisions were made; they do not override the current implementation.

---

## Section A — Current Project State

**Status:** Version 1 — feature-complete for all planned milestones.

**What is implemented:**
- Full authentication (local email/password; Google OAuth sign-in for existing local users)
- Group creation and management with three-tier RBAC (owner/admin/member)
- Member management with balance-guarded removal
- Expense recording with EQUAL and EXACT split strategies
- Dynamic balance computation from an immutable financial ledger
- Idempotent, ACID-safe settlement recording with row-level locking
- Greedy two-pointer debt simplification graph algorithm
- Full browser UI: 5-tab group detail (Members, Expenses, Balances, Suggestions, History)
- Postman/Newman API test suite covering all routes and edge cases
- Production configuration for Render deployment

**What remains (intentionally deferred):**
- PERCENT split type (validator rejects with 400; calculator has extension comment)
- Google OAuth sign-up (infrastructure exists; product decision to disable in V1)
- Ownership transfer (service throws 501)
- Automated unit tests (tests/ directory exists but is empty)
- Migration runner script (migrations run manually via psql)
- Email/password reset
- GitHub Actions CI integration (workflow template documented)

**Deployment:** Configured for Render (Node.js web service + managed PostgreSQL). Deployed URL not recorded in repository.

**Test status:** Postman collection passes all tests against a local instance when run after a database reset. The `tests/` directory is empty; no Jest or Mocha unit tests exist.

**Stack:**
- Node.js >= 18.0.0 (ES Modules, `"type": "module"`)
- Express 4.x
- PostgreSQL (no specific version pinned; standard pg-compatible SQL)
- EJS + express-ejs-layouts
- Bootstrap 5.3.3 + Bootstrap Icons 1.11.3 (CDN)
- Passport.js (Local + Google OAuth 2.0 strategies)
- bcrypt
- express-session + connect-flash
- helmet, morgan
- pg (node-postgres driver)
- nodemon (devDependency), newman (devDependency)

---

## Section B — Core Product Idea

People in groups share costs unevenly. Over time, tracking who owes what becomes difficult and error-prone.

The Expense Settlement Engine lets a group record shared expenses, see who owes whom at any point, and record physical repayments. The key product insight is that the system never needs to be "reset" — every financial event is appended to an immutable ledger, and the current state is always computed from that ledger.

**Primary use cases:** Roommates splitting bills, friends on a trip, any temporary shared financial arrangement.

---

## Section C — Architecture

### Overall Architecture

```
Browser / Postman
        |
   (Accept: text/html)          (Accept: application/json)
        |                                |
  Pages Routes               JSON API Routes
        |                                |
  Page Services               Controllers
        |                                |
  Domain Services  <---------------------+
        |
  Repositories (all SQL)
        |
  Algorithms (pure functions, no I/O)
        |
  PostgreSQL
```

### Layering Rules
- **Routes**: middleware wiring only. No business logic.
- **Controllers**: Extract request data, call one service method, return response. No business logic.
- **Services**: All business rules, domain invariants, transaction orchestration. No HTTP awareness.
- **Repositories**: All SQL. No logic.
- **Page Services**: Compose multiple domain service calls for SSR pages. Never called by API routes.
- **Algorithms**: Pure functions with no I/O, no side effects.

### Content Negotiation
Browser page routes render EJS, while JSON API routes return structured JSON. Selected shared endpoints use content negotiation where both browser and API clients are supported.

---

## Section D — Database Schema

**Migration order:** 001 to 009. Foreign keys deferred to 008 for clean separation of structure vs. relationships. Indexes added last in 009 so they build on empty tables.

### Table: users
- `id BIGSERIAL PRIMARY KEY`
- `name VARCHAR(100) NOT NULL CHECK (length(trim(name)) > 0)`
- `email VARCHAR(255) NOT NULL UNIQUE`
- `password_hash VARCHAR(255) NULL` — NULL for OAuth-only accounts
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### Table: groups
- `id BIGSERIAL PRIMARY KEY`
- `name VARCHAR(100) NOT NULL CHECK (length(trim(name)) > 0)`
- `created_by BIGINT NOT NULL` — FK to users(id)
- `created_at, updated_at TIMESTAMPTZ`

### Table: memberships
- `id BIGSERIAL PRIMARY KEY`
- `group_id BIGINT NOT NULL` — FK to groups(id) ON DELETE CASCADE
- `user_id BIGINT NOT NULL` — FK to users(id)
- `role VARCHAR(20) NOT NULL CHECK (role IN ('owner', 'admin', 'member'))`
- `joined_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `UNIQUE (group_id, user_id)`

VARCHAR+CHECK is used instead of PostgreSQL ENUM because adding new role values to ENUM requires `ALTER TYPE` with an exclusive lock; CHECK on VARCHAR is a simpler, reversible DDL change.

Membership rows are the lock target for concurrent settlements (`SELECT FOR UPDATE`).

### Table: expenses (IMMUTABLE)
- `id BIGSERIAL PRIMARY KEY`
- `group_id BIGINT NOT NULL`
- `paid_by BIGINT NOT NULL`
- `description VARCHAR(255) NOT NULL`
- `amount_paise BIGINT NOT NULL CHECK (amount_paise > 0)`
- `split_type VARCHAR(20) NOT NULL CHECK (split_type IN ('EQUAL', 'EXACT'))`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- No `updated_at` — schema-level immutability signal.

### Table: expense_splits (IMMUTABLE)
- `id BIGSERIAL PRIMARY KEY`
- `expense_id BIGINT NOT NULL` — FK to expenses(id) ON DELETE CASCADE
- `user_id BIGINT NOT NULL` — FK to users(id)
- `share_paise BIGINT NOT NULL CHECK (share_paise >= 0)` — >= 0 (not > 0) for EQUAL rounding
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `UNIQUE (expense_id, user_id)`

Only participants with share > 0 are stored. The SUM invariant is enforced in the service layer (cannot be enforced by SQL CHECK across rows).

### Table: settlements (IMMUTABLE)
- `id BIGSERIAL PRIMARY KEY`
- `group_id BIGINT NOT NULL`
- `from_user BIGINT NOT NULL`
- `to_user BIGINT NOT NULL`
- `amount_paise BIGINT NOT NULL CHECK (amount_paise > 0)`
- `created_by BIGINT NOT NULL` — always from_user in V1
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- No `updated_at`. No DELETE path in repository.

### Table: idempotency_keys
- `id BIGSERIAL PRIMARY KEY`
- `key VARCHAR(255) NOT NULL UNIQUE`
- `user_id BIGINT NOT NULL`
- `request_hash VARCHAR(64) NOT NULL` — SHA-256 of sorted {groupId, toUserId, amountPaise}
- `status VARCHAR(20) NOT NULL CHECK (status IN ('processing', 'completed', 'failed'))`
- `response_body JSONB NULL`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `expires_at TIMESTAMPTZ NOT NULL` — TTL 24 hours

### Indexes (migration 009)
| Index | Table | Columns | Query it supports |
|---|---|---|---|
| idx_memberships_group_id | memberships | group_id | List all members of a group |
| idx_memberships_user_id | memberships | user_id | Dashboard: user's groups |
| idx_expenses_group_id_created_at | expenses | (group_id, created_at DESC) | Paginated expense list |
| idx_expense_splits_expense_id | expense_splits | expense_id | Splits for one expense |
| idx_expense_splits_user_id | expense_splits | user_id | Balance aggregation |
| idx_settlements_group_id_created_at | settlements | (group_id, created_at DESC) | Paginated history |
| idx_idempotency_keys_expires_at | idempotency_keys | expires_at | Cleanup job |


---

## Section E — Domain Invariants

| ID | Invariant | Enforcement |
|---|---|---|
| INV-U1 | Email uniqueness | PostgreSQL UNIQUE on users.email |
| INV-U2 | Email normalized to lowercase | auth.service.js normalizeEmail() before INSERT/SELECT |
| INV-U3 | Password 8-72 chars, letter+digit | auth.validator.js |
| INV-G1 | Group name not empty/whitespace | PostgreSQL CHECK + service trim |
| INV-M1 | No duplicate membership | PostgreSQL UNIQUE (group_id, user_id) |
| INV-M2 | Role must be owner/admin/member | PostgreSQL CHECK |
| INV-M3 | Owner cannot be removed | group.service.js removeMember() |
| INV-M4 | Member with non-zero balance cannot be removed | group.service.js: computeBalances check |
| INV-M5 | Ownership transfer not in V1 | group.service.js throws NotImplementedError (501) |
| INV-E1 | Expense amount > 0 | PostgreSQL CHECK + validator |
| INV-E2 | split_type in ('EQUAL', 'EXACT') | PostgreSQL CHECK |
| INV-E3 | All participants are group members | expense.service.js pre-transaction Set check |
| INV-E4 | No duplicate participants | expense.service.js Set check + PostgreSQL UNIQUE |
| INV-E5 | EXACT: SUM(share_paise) = amount_paise | expense.service.js before BEGIN |
| INV-E6 | EQUAL remainder to lowest userIds | splitCalculator.js deterministic rule |
| INV-E7 | Expenses are immutable | No UPDATE in expense.repository.js |
| INV-E8 | Cannot delete expense if participants have settlements | hasSettlementsForExpense() query |
| INV-B1 | SUM(netBalance) = 0 | balance.service.js assertion after every computation |
| INV-S1 | Settlement amount > 0 | PostgreSQL CHECK + validator |
| INV-S2 | from_user netBalance < 0 (owes money) | settlement.service.js validateSettlement() under lock |
| INV-S3 | amountPaise <= abs(from_user.netBalance) | settlement.service.js validateSettlement() under lock |
| INV-S4 | to_user netBalance > 0 (is owed) | settlement.service.js validateSettlement() under lock |
| INV-S5 | Settlements immutable | No UPDATE or DELETE in settlement.repository.js |
| INV-I1 | Same key + different payload = 409 | settlement.service.js request_hash comparison |
| INV-I2 | Concurrent duplicate key = 409 | PostgreSQL UNIQUE (key) + 23505 handler |

---

## Section F — Authentication

### Local Registration
1. `validateRegister`: name, email format, password policy (8-72 chars, must contain letter and digit)
2. `auth.service.register()`: normalizeEmail(), uniqueness check, bcrypt hash
3. `req.session.regenerate()` before `req.logIn()` — session fixation prevention
4. Browser: redirect. API: JSON 201.

### Local Login
1. `validateLogin`: presence checks
2. `passport.authenticate('local', { failWithError: true })` — Passport Local Strategy verifies credentials
3. `req.session.regenerate()` before `req.logIn()` — session fixation prevention

### Password Storage
- bcrypt with default cost factor
- `password_hash` is NULL for OAuth-only accounts
- Only `findUserByEmailWithHash` returns `password_hash`; all other user queries omit it

### Logout (three steps)
1. `req.logout(cb)` — removes Passport session data
2. `req.session.destroy(cb)` — removes session from store
3. `res.clearCookie(config.session.cookieName)` — removes cookie from browser

### Session Configuration
- `secure: config.env === 'production'` (HTTPS-only in production)
- `httpOnly: true`
- `sameSite: 'lax'` (baseline CSRF; allows OAuth redirects)
- `maxAge: 86400000` (24 hours)
- `app.set('trust proxy', 1)` — required for reverse proxy deployments

### Google OAuth
Strategy conditionally registered: `if (config.oauth.google.clientID)`. New Google accounts receive 501 (intentional V1 product decision). Existing local accounts matched by email can sign in via Google.

### Authentication Middleware
- `isAuthenticated`: JSON API routes — returns 401 JSON if not authenticated
- `requireAuth`: Page routes — redirects to /auth/login with `Cache-Control: no-store`

---

## Section G — Authorization

`authorize(roles)` middleware:
1. Reads `req.params.groupId`
2. Queries memberships for `(req.user.id, groupId)`
3. If no row: 403 (not 404 — IDOR prevention; 404 would confirm the group ID exists)
4. If role not in `roles`: 403
5. Attaches `req.membershipRole` to avoid second DB query in service

Fine-grained decisions in services:
- Member can only delete their own expense (checks `expense.paid_by === requesterId`)
- Owner cannot be removed (`targetMembership.role === 'owner'`)
- User cannot update their own role
- Member removal requires zero net balance

---

## Section H — Expense Domain

### Structure
`paid_by` records who physically paid. Payer does not need to appear in the split participant list. `split_type` determines the calculation algorithm.

### EQUAL Split (splitCalculator.js computeEqualSplits)
1. Sort participants by userId ASC (determinism)
2. `baseShare = floor(amountPaise / n)`
3. `remainder = amountPaise mod n`
4. First `remainder` participants (lowest userIds) receive `baseShare + 1`
5. Remaining receive `baseShare`

`SUM(sharePaise) = amountPaise` exactly by definition of integer division. The remainder rule is deterministic and frozen.

### EXACT Split (splitCalculator.js computeExactSplits)
- Filters participants with sharePaise = 0 before storing (0-share members not stored)
- Service pre-verifies SUM = amountPaise before BEGIN
- PostgreSQL UNIQUE constraint prevents duplicate participants

### Immutability
No UPDATE path exists in expense.repository.js or settlement.repository.js.

### Deletion Guard
Before deleting: `hasSettlementsForExpense()` checks if any settlement involves the expense's payer or any split participant. If yes: 409 ConflictError.

---

## Section I — Balance Engine

### Mathematical Model
```
netBalance = totalPaid - totalShare + totalSent - totalReceived
```

- `totalPaid` = SUM(expenses.amount_paise WHERE paid_by = userId AND group_id)
- `totalShare` = SUM(expense_splits.share_paise JOIN expenses WHERE group_id AND user_id)
- `totalSent` = SUM(settlements.amount_paise WHERE from_user = userId AND group_id)
- `totalReceived` = SUM(settlements.amount_paise WHERE to_user = userId AND group_id)

Positive = owed money. Negative = owes money. Zero = settled.

### Data Sources
Three queries executed in parallel (`Promise.all`) for API endpoints, or sequentially when called inside a settlement transaction (same pg client, single connection):
1. `membershipRepository.findMembersByGroup()` — authoritative member list
2. `expenseRepository.findExpenseAggregates()` — FULL OUTER JOIN of expenses + expense_splits
3. `settlementRepository.findSettlementAggregates()` — FULL OUTER JOIN of sent + received

FULL OUTER JOIN is used because a member might appear on only one side (e.g., only as a payer). COALESCE handles nulls.

### Zero-Sum Invariant
`balance.service.js` always asserts `SUM(netBalance) = 0` after computation. Failure throws an unhandled Error (not AppError) to crash the request visibly — this indicates a code bug, not a user error.

### BIGINT Coercion
The `pg` driver returns BIGINT as JavaScript strings. Every repository method explicitly casts financial columns via `Number()` before returning. This was a real bug discovered during testing (see bug_log.md entries 1-4).

---

## Section J — Settlement Engine (Full Flow)

### Request Entry
```
POST /groups/:groupId/settlements
X-Idempotency-Key: <uuid>
Body: { toUserId, amountPaise }
```

### Flow
1. `validateIdempotencyKeyHeader` — presence and format check on header
2. `validateCreateSettlement` — body validation
3. `authorize([OWNER, ADMIN, MEMBER])` — requester is group member
4. Controller calls `settlement.service.createSettlement(groupId, fromUserId, toUserId, amountPaise, idempotencyKey)`

Inside `createSettlement`:

a. Build `requestHash = SHA-256(JSON.stringify sorted {groupId, toUserId, amountPaise})`

b. `BEGIN`

c. Read idempotency_keys for this key:
   - `completed` + same hash → ROLLBACK, return cached response (200, no re-execution)
   - `completed` + different hash → throw 409
   - `processing` → throw 409 (concurrent duplicate request)
   - `failed` → DELETE failed row, continue
   - not found → continue

d. INSERT idempotency_keys (status='processing', expires_at = NOW() + 24h)
   - If 23505 Conflict: two concurrent requests raced; re-read and handle

e. `lockMembershipRows({client, groupId, userIds: [fromUserId, toUserId]})`
   - Sorts userIds ascending before query
   - SQL: `SELECT id, user_id FROM memberships WHERE group_id = $1 AND user_id = ANY($2) ORDER BY user_id ASC FOR UPDATE`

f. Verify both lock rows returned (both users are current members)

g. `balanceService.computeBalances(groupId, { client })` — sequential reads on locked client

h. `validateSettlement(balances, fromUserId, toUserId, amountPaise)`:
   - from_user.netBalance < 0
   - abs(from_user.netBalance) >= amountPaise
   - to_user.netBalance > 0
   - SUM(netBalance) = 0 checkpoint

i. `settlementRepository.insertSettlement(client, {...})` — INSERT RETURNING

j. Build `responseBody` from settlement row

k. `idempotencyRepository.completeIdempotencyKey(client, key, userId, responseBody)` — UPDATE status='completed', response_body = $responseBody

l. COMMIT

m. Return `{ settlement: responseBody, statusCode: 201 }` (or 200 on replay)

### Rollback
Any exception at any step triggers ROLLBACK in the catch block. `finally` always calls `client.release()`.

### Crash Recovery
If server crashes after COMMIT but before response: client retries, finds key='completed', returns cached 200. No double-recording.

If server crashes before COMMIT: transaction is automatically rolled back by PostgreSQL. Key stays at 'processing' or was never inserted. Client retries after the window or with a new key.

---

## Section K — Graph Algorithm (debtSimplifier.js)

### Input
`Array<{ userId, name, netBalance }>` — output of balance engine. All members including zero-balance.

### Output
`Array<{ fromUserId, fromName, toUserId, toName, amountPaise }>` — suggested transfers.

### Algorithm
1. Copy input (never mutate caller data)
2. Separate: `debtors` (netBalance < 0), `creditors` (netBalance > 0). Members with 0 are ignored.
3. Sort debtors: `netBalance ASC, userId ASC` (most negative first; userId is deterministic tie-breaker)
4. Sort creditors: `netBalance DESC, userId ASC` (most positive first)
5. Two-pointer loop:
   - `amount = min(-debtor.netBalance, creditor.netBalance)`
   - Push suggestion
   - Reduce both working copies by amount
   - Advance pointer for whichever side reaches 0
6. Return suggestions

### Proofs
- Termination: each iteration advances at least one pointer over finite arrays
- Sum-preservation: each transfer changes debtor by +t and creditor by -t; SUM change = 0; starting sum = 0 => ending sum = 0

### Complexity
O(U log U) sort + O(U) two-pointer = O(U log U) total. O(k) output where k <= U-1.

### Correctness Note
The algorithm produces a practically minimal set for most inputs. It does not prove the globally minimum number of transfers (NP-hard). Documentation says "simplified set", not "minimum".

---

## Section L — Frontend

### Why EJS
The project's focus is backend engineering. EJS makes every page load a visible, full-stack round-trip through the entire pipeline. React would shift complexity client-side and obscure backend decisions.

### Bootstrap + Dark Theme
- Bootstrap 5.3.3, native `data-bs-theme` dark mode
- Default theme is dark (set in `theme-init.js` before paint — prevents FOUC)
- `localStorage` persistence. Toggle in navbar.

### Selective Fetch (not SPA)
Fetch is used only where it improves UX:
- Member autocomplete search
- Expense add/delete, settlement record, member add/remove (POST/DELETE, then page reload)
- Group rename (modal PATCH, in-place name update)
- Client-side expense search (filter on rendered list, no network call)

Page reloads are intentional — EJS template is single source of display truth.

### Expense Details Modal
Split data embedded server-side as `data-splits` JSON on each expense row. `expense.js` reads the attribute and renders the breakdown inside a modal — no Fetch call.

### Flash + Toast Pattern
- `connect-flash` stores one-time messages in session
- `setLocals.js` exposes them as `res.locals.error/success`
- `flash.ejs` renders them on page load
- For AJAX-triggered reloads: `sessionStorage.getItem('pendingToast')` consumed by `app.js` to display a Bootstrap Toast

### Page Services
Tab-aware: only fetch data for the active tab. e.g., if `activeTab === 'expenses'`, only expenses and splits are fetched; other tabs are skipped.

### Reusable Partials
`head.ejs`, `navbar.ejs`, `flash.ejs`, `pagination.ejs`, `group-card.ejs`, `empty-state.ejs`, `toast-container.ejs`

---

## Section M — Testing

### Strategy
Three complementary layers:
1. Postman Collection (Collection Runner + Newman CLI)
2. Manual test cases documentation (docs/testing/manual_api_test_cases.md)
3. Manual two-window concurrency tests

### Postman Collection — Coverage Areas
- Health check
- User registration + login
- Group CRUD
- Member management
- Expense CRUD (EQUAL and EXACT)
- Balance engine (zero-sum verification)
- Settlement engine (happy path, idempotency replay, conflict)
- Authorization edge cases (401/403)
- Business rule violations (409/422/501)
- Concurrency scenarios
- Regression suite

### Bugs Found and Fixed
| # | Issue | Fix |
|---|---|---|
| 1-4 | BIGINT returned as JS string by pg driver | All repositories cast with Number() |
| 5 | Route path mismatch: `/settlements/suggestions` vs `/settlement-suggestions` | Postman collection updated to match implementation |

### Limitations
- Google OAuth cannot be automated in Postman (browser flow required)
- True concurrency tests require two separate Postman windows
- `tests/` directory is empty; no Jest unit tests exist

---

## Section N — Deployment

### Platform: Render

```
Internet
  -> Render Load Balancer (HTTPS termination)
  -> Node.js process (HTTP internally, port from $PORT)
  -> PostgreSQL (SSL required in production)
```

### Production-Specific Code
| File | Change | Reason |
|---|---|---|
| app.js | `app.set('trust proxy', 1)` | Trust X-Forwarded-Proto from Render LB |
| app.js | `cookie.secure: true` when production | HTTPS-only session cookie |
| app.js | `morgan('combined')` when production | Apache-format logs for log aggregators |
| database.js | `ssl: { rejectUnauthorized: false }` when production | Render managed DB requires SSL |
| env.js | `DATABASE_URL` checked first | Render provides this natively |

### Required Environment Variables
`NODE_ENV=production`, `DATABASE_URL`, `SESSION_SECRET`, `PORT` (auto-provided by Render)

### Known Deployment Limitations
- No migration runner; must run psql manually after first deploy
- No background job for idempotency_keys cleanup
- No rate limiting
- Session store defaults to in-memory (not suitable for multi-instance)
- Deployed URL not recorded in repository

---

## Section O — Design Decisions

### Decision: Immutable Financial Ledger
**Chosen:** No UPDATE on expenses, expense_splits, settlements.
**Why:** Audit trail correctness. Every balance computation can be reproduced from original entries.
**Rejected:** Editing expenses, soft-delete, versioning.
**Interview:** "Why can't you edit an expense?" — Immutability is intentional, not missing.

---

### Decision: Dynamic Balance Computation
**Chosen:** Balance computed from ledger on every request; never stored.
**Why:** Stored balances can become inconsistent. Dynamic computation guarantees correctness.
**Rejected:** Running balance in memberships table, cached balance with invalidation.
**Interview:** "Why not store the balance?" / "What about scale?" — materialized view, snapshot as V2.

---

### Decision: Integer Paise
**Chosen:** `BIGINT` paise throughout. 1 INR = 100 paise.
**Why:** IEEE 754 floating-point cannot represent decimal fractions exactly. `0.1 + 0.2 != 0.3`. Integer arithmetic on paise is exact.
**Rejected:** DECIMAL/NUMERIC (slower, more complex), float (wrong).
**Interview:** "How do you handle currency?" — Industry standard (Stripe, Razorpay use integer minor units).

---

### Decision: SELECT FOR UPDATE on Membership Rows
**Chosen:** Lock membership rows of both participants during settlement.
**Why:** Balance must not change between computation and insert. Membership rows are stable lock proxies.
**Rejected:** Table-level lock (serializes all settlements globally), advisory locks (complex), optimistic concurrency (retry loop complexity for financial operations).

---

### Decision: Deterministic Lock Ordering
**Chosen:** Always sort userIds ASC before `lockMembershipRows`.
**Why:** Deadlock requires a circular wait. Consistent lock ordering prevents circular waits.
**Interview:** "How do you prevent deadlocks?" — Concrete, verifiable answer in codebase.

---

### Decision: EJS over React
**Chosen:** EJS server-side rendering.
**Why:** Backend engineering focus. Full request pipeline visible on every page load. React would obscure backend decisions.
**Interview:** "Why not React?" — Intentional technology choice aligned with project goals.

---

### Decision: VARCHAR+CHECK over PostgreSQL ENUM
**Chosen:** `role VARCHAR(20) CHECK (role IN ('owner','admin','member'))`.
**Why:** Adding values to ENUM requires ALTER TYPE with exclusive lock. CHECK on VARCHAR is simpler and reversible.

---

### Decision: Deferred Foreign Keys (migration 008)
**Chosen:** All FKs in a single dedicated migration after all tables exist.
**Why:** Single file = complete relational model in one PR review. Enables parallel table development. Dependency-free rollback.

---

## Section P — Trade-offs

| Decision | What was gained | What was sacrificed |
|---|---|---|
| Dynamic balances | Always correct | Performance at high row counts |
| Membership-row locking | Parallel settlements between different pairs | More complex lock target reasoning |
| EJS | Full backend pipeline visibility | Richer client UX |
| Selective Fetch | Simple state management | Less SPA-like navigation speed |
| Integer paise | Arithmetic exactness | Requires division + rounding care in EQUAL split |
| Immutable records | Audit trail | User cannot edit expense descriptions |
| Pre-validation in service | Clear error messages | Duplicate logic (service + DB constraint) |
| Client-side expense search | No network round-trip | Search only within current page |
| Parallel DB queries | Performance | Must switch to sequential inside transactions |
| Batch splits fetch | No N+1 | Slightly more complex array-to-Map transform |

---

## Section Q — Known Limitations and Technical Debt

| Issue | Impact | Why Accepted | Possible Fix |
|---|---|---|---|
| No migration runner | Manual psql for deploy/dev | Low V1 priority | Node script: read migrations/ in order |
| Empty tests/ directory | No unit test coverage | Postman covers routes; algorithms manually verified | Jest unit tests for pure functions |
| No idempotency cleanup job | Table grows unbounded | Low volume in V1; index exists | Cron: DELETE WHERE expires_at < NOW() |
| In-memory session store | Lost on restart; no multi-instance | Single-instance V1 | connect-pg-simple or connect-redis |
| No rate limiting | Login brute-force possible | Dev/demo scope | express-rate-limit on auth routes |
| BIGINT as JS string | Explicit Number() cast required everywhere | pg driver behaviour | Handled consistently in all repositories |
| Google OAuth sign-up disabled | Users cannot register via Google | Product decision | Upsert in Google strategy callback |

---

## Section R — Future Roadmap

### Version 1 — Complete
All planned milestones implemented and Postman-tested.

### Version 1.1 (Next)
- Migration runner script
- Unit tests for pure algorithm functions (Jest)
- Idempotency key cleanup cron job
- Rate limiting on authentication routes
- Persistent session store (connect-pg-simple)

### Version 2
- PERCENT split type
- Google OAuth sign-up
- Ownership transfer
- Expense editing via reversal entry pattern
- Group-level spending reports
- Email notifications
- Mobile app using existing JSON API

---

## Section S — Interview Memory

**Why immutable ledger?**
Financial audit trail. Every balance can be reproduced from original entries. Code: no UPDATE in expense.repository.js, settlement.repository.js. Sections D, O.

**Why not store balances?**
Stored derived values can become inconsistent. Dynamic computation is always correct. Code: balance.service.js computeBalances(). Section I, O.

**Why integer paise?**
IEEE 754 cannot represent decimal fractions exactly. Integer arithmetic is exact. Code: all schema columns BIGINT, all repositories cast with Number(). Section O.

**Why SELECT FOR UPDATE?**
Balance must not change between computation and settlement insert. Code: lockMembershipRows() in membership.repository.js. Sections J, O.

**How is deadlock prevented?**
Deterministic lock ordering (userIds sorted ASC). Circular wait cannot form. Code: lockMembershipRows() sorts before query + SQL ORDER BY user_id ASC. Section O.

**How does idempotency work?**
X-Idempotency-Key header + SHA-256 request hash + processing/completed state machine. Same key + same payload = cached response. Code: settlement.service.js full flow. Section J.

**What happens if server crashes mid-settlement?**
Before COMMIT: PostgreSQL auto-rollback. Client retries; key is absent or 'processing'. After COMMIT: key is 'completed'; client retry gets cached 200. Section J.

**How does the graph algorithm work?**
Greedy two-pointer: sort debtors descending magnitude, creditors ascending; pair largest debtor with largest creditor; transfer minimum of the two magnitudes; advance pointer for the settled side. O(U log U). Code: debtSimplifier.js. Section K.

**Why EJS not React?**
Project focus is backend engineering. EJS makes every page load a visible full-stack round-trip. React would obscure backend decisions. Section L, O.

**How are split sum invariants enforced?**
SQL CHECK cannot aggregate across rows. Service layer verifies SUM(sharePaise) = amountPaise before BEGIN. Balance zero-sum asserted after every computation. Sections E, H, I.

**Why is non-member request 403 not 404?**
IDOR prevention — 404 confirms the group ID exists. 403 makes group ID enumeration useless. Code: authorize.js comment. Section G.

**How would you scale?**
1. Add materialized view or periodic balance snapshot for high-volume groups. 2. Move session store to Redis. 3. Add read replicas for balance queries. 4. Consider group-scoped sharding if group count grows very large.

