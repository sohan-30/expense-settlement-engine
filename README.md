# Expense Settlement Engine

A transaction-safe, full-stack expense-sharing platform that computes group balances from an immutable financial ledger and simplifies group debts into a reduced set of settlement suggestions using a greedy two-pointer algorithm.

---

## Overview

Groups of people who share expenses — roommates, travellers, friends splitting a dinner — face the recurring problem of tracking who owes what, and making sure payments are recorded safely and fairly.

The Expense Settlement Engine solves this by:

- Recording every expense and split as an **immutable ledger entry** (no UPDATE ever runs on financial rows)
- **Computing** net balances live from the ledger on every request rather than storing a mutable balance counter
- Suggesting a reduced set of payments that would settle all debts using a **greedy two-pointer graph algorithm**
- Guaranteeing **exactly-once settlement execution** using idempotency keys, ACID transactions, and row-level locking

---

## Key Features

| Feature | Details |
|---|---|
| **Authentication** | Local (email + password) via Passport.js. Session-based. bcrypt password hashing. |
| **Google OAuth** | Existing local users can sign in with Google; Google-based account creation is intentionally disabled in V1. |
| **Groups** | Create groups, manage members, RBAC roles (owner / admin / member) |
| **Expense Splitting** | EQUAL (deterministic remainder allocation) and EXACT (custom shares) split types |
| **Dynamic Balances** | Net positions computed live from ledger — never stored as mutable rows |
| **Settlement Suggestions** | Greedy two-pointer debt simplification O(U log U) |
| **Idempotent Settlements** | SHA-256 request hash + processing/completed state machine prevents double-recording |
| **Concurrent Safety** | PostgreSQL SELECT FOR UPDATE with deterministic lock ordering prevents deadlocks |
| **Expense Details Modal** | Read-only per-expense split breakdown for the full ledger record |
| **Settlement History** | Paginated immutable settlement log with relative timestamps |
| **Responsive UI** | Bootstrap 5.3 dark-first theme, scrollable tabs on mobile, touch-target sizing |
| **Health Endpoint** | GET /health returns DB connectivity status |
| **API + Browser** | Browser page routes render EJS, while JSON API routes return structured JSON. Selected shared endpoints use content negotiation where both browser and API clients are supported. |

---

## Engineering Highlights

### Immutable Financial Ledger
`expenses`, `expense_splits`, and `settlements` are treated as immutable financial records: the application exposes no update operations for these tables. Financial rows have no update path. Expense deletion is guarded by settlement-history checks and removes the expense and its splits when the V1 deletion preconditions are satisfied.

### Dynamic Balance Computation
Balances are not stored anywhere. They are computed fresh on every request by aggregating ledger data:

```
netBalance = totalPaid - totalShare + totalSent - totalReceived
```

The zero-sum invariant (`sum(netBalance) = 0`) is asserted in the service layer on every computation.

### Integer Paise Storage
All monetary values are stored as `BIGINT` paise (1 Rupee = 100 paise). No floating-point arithmetic is ever applied to money. The `pg` driver returns BIGINT columns as JavaScript strings; every repository method explicitly casts to `Number` before returning.

### ACID Settlements with Row-Level Locking
Every settlement executes inside a single PostgreSQL transaction:
1. Insert idempotency key with status `processing`
2. Acquire `SELECT FOR UPDATE` locks on both participants membership rows
3. Compute balances on the locked snapshot
4. Validate business rules (from-user owes, amount <= debt, to-user is owed)
5. Insert the settlement record
6. Mark idempotency key `completed` with cached response body
7. COMMIT

### Deterministic Lock Ordering
Membership rows are always locked `ORDER BY user_id ASC` across all concurrent transactions. This eliminates the circular wait condition required for deadlock.

### Layered Architecture
The codebase enforces strict layer separation:
- **Routes**: middleware wiring only
- **Controllers**: HTTP translation (req to service to res), no logic
- **Services**: business invariants, domain rules
- **Repositories**: all SQL, no logic
- **Page Services**: data aggregation for SSR pages (no direct DB access)

### Batch Splits Query
The Expenses tab fetches all expense splits for the current page in a single `WHERE expense_id = ANY($1)` query, then groups results in JavaScript — eliminating N+1 database calls regardless of page size.

---

## Architecture

```
Browser / Postman
        |
        +---> Pages Routes (SSR) ---> Page Services
        |                                    |
        +---> JSON API Routes ---> Controllers
                                        |
                                    Services <---> Algorithms (pure functions)
                                        |
                                   Repositories
                                        |
                                   PostgreSQL
```

**Client Handling**: Browser page routes render EJS, while JSON API routes return structured JSON. Selected shared endpoints use content negotiation where both browser and API clients are supported.

---

## Database Design

| Table | Purpose | Immutable? |
|---|---|---|
| `users` | Registered accounts (local + OAuth-ready) | No (profile data) |
| `groups` | Shared expense groups | Name is editable |
| `memberships` | User-group junction with RBAC role | Role is editable |
| `expenses` | Immutable financial event (amount, payer, split type) | Yes |
| `expense_splits` | Immutable per-member share at time of expense | Yes |
| `settlements` | Immutable physical payment record | Yes |
| `idempotency_keys` | Deduplication store for settlement requests | Status only |

**Key schema decisions:**
- Money is `BIGINT` paise throughout — no DECIMAL, no FLOAT
- `memberships.role` is `VARCHAR(20) CHECK (role IN ('owner','admin','member'))` — VARCHAR+CHECK preferred over PostgreSQL ENUM for easier schema evolution
- Foreign keys are defined in a single dedicated migration (`008_add_foreign_keys.sql`) for clarity of the entire relational model
- Cascade delete: `memberships ON DELETE CASCADE` (group deleted means memberships removed); `expense_splits ON DELETE CASCADE` (expense deleted means splits removed)

---

## Balance and Settlement Algorithm

**Balance pipeline:**
```
expenses + expense_splits  -->  SUM(amount_paise) per payer
settlements                -->  SUM(amount_paise) per from_user / to_user
                                        |
netBalance = totalPaid - totalShare + totalSent - totalReceived
                                        |
Zero-sum assertion: sum(netBalance) must = 0
```

**Debt simplification (debtSimplifier.js):**
1. Separate members into debtors (netBalance < 0) and creditors (netBalance > 0)
2. Sort debtors ascending (most negative first), creditors descending (most positive first), with userId as tie-breaker for determinism
3. Greedily pair the largest debtor with the largest creditor; transfer the minimum of their two magnitudes
4. Advance the pointer of whichever side is fully settled
5. Repeat until all balances are zero

**Complexity:** O(U log U) dominated by sort; O(U) two-pointer loop. Produces at most U-1 transfer suggestions where U = number of members.

---

## Concurrency and Transaction Safety

### Idempotency State Machine
Every settlement POST requires an `X-Idempotency-Key` header (UUID). The key goes through a state machine:

```
Client sends key
  -> key not found          -> INSERT status='processing' -> execute -> UPDATE status='completed'
  -> status='completed' AND same hash  -> return cached response (200, no re-execution)
  -> status='processing'    -> 409 Conflict (retry later)
  -> status='failed'        -> DELETE row; retry from scratch
  -> key reused, diff hash  -> 409 Conflict (misuse)
```

### Row-Level Locking
Only the two participants membership rows are locked — not the group, not the expense table. This allows concurrent settlements between different pairs in the same group to proceed in parallel.

### Deadlock Prevention
All transactions sort `userIds` ascending before calling `lockMembershipRows`. Both the application layer and the SQL clause enforce `ORDER BY user_id ASC`. A circular wait cannot form when all transactions acquire locks in the same total order.

### Race-Condition Guard
The idempotency INSERT uses PostgreSQL's `UNIQUE (key)` constraint. If two concurrent requests both pass the "key not found" check, only one INSERT succeeds. The loser catches `error.code === '23505'` and re-reads the row.

---

## Authentication and Authorization

**Authentication:**
- Local strategy: email + bcrypt password verification via Passport.js
- Sessions: `express-session` with `SESSION_SECRET`, `httpOnly: true`, `secure: true` in production, `sameSite: lax`
- Session fixation prevention: `req.session.regenerate()` is called before `req.logIn()` on both register and login
- Logout: three steps — `req.logout()` then `req.session.destroy()` then `res.clearCookie()`
- Google OAuth: strategy registered and guarded by `if (config.oauth.google.clientID)`. Existing local users can sign in with Google; Google-based account creation is intentionally disabled in V1 (returns 501).

**Authorization — role privilege matrix:**

| Action | Owner | Admin | Member |
|---|---|---|---|
| View group, balances, expenses | Yes | Yes | Yes |
| Rename group | Yes | Yes | No |
| Add / remove / change member role | Yes | Yes | No |
| Add expenses | Yes | Yes | Yes |
| Delete own expenses | Yes | Yes | Yes |
| Delete any expense | Yes | Yes | No |
| Record settlement | Yes | Yes | Yes |
| Remove group owner | No | No | No |

The `authorize()` middleware sets the minimum role gate. Fine-grained decisions are enforced in the service layer.

---

## API Overview

Browser page routes render EJS, while JSON API routes return structured JSON. Selected shared endpoints use content negotiation where both browser and API clients are supported.

**Authentication** — POST /auth/register, POST /auth/login, POST /auth/logout, GET /auth/me

**Groups** — GET /groups, POST /groups, GET /groups/:groupId, PATCH /groups/:groupId

**Members** — GET /groups/:groupId/members, POST /groups/:groupId/members, PATCH /groups/:groupId/members/:userId, DELETE /groups/:groupId/members/:userId

**Expenses** — GET /groups/:groupId/expenses, POST /groups/:groupId/expenses, GET /groups/:groupId/expenses/:expenseId, GET /groups/:groupId/expenses/:expenseId/splits, DELETE /groups/:groupId/expenses/:expenseId

**Balances** — GET /groups/:groupId/balances, GET /groups/:groupId/settlements/suggestions

**Settlements** — GET /groups/:groupId/settlements, POST /groups/:groupId/settlements

**Pages** — GET /, GET /auth/login, GET /auth/register, GET /dashboard, GET /groups/:groupId

**Utility** — GET /health, GET /api/users/search

A Postman collection (`ExpenseSettlementEngine.postman_collection.json`) and environment (`ExpenseSettlementEngine.postman_environment.json`) are included at the repository root.

---

## Testing

The project is tested via a structured Postman collection organized into six levels:

| Level | Coverage |
|---|---|
| Health check + happy path | Full golden-path user journey |
| Validation tests (400) | Missing fields, type errors, bound violations |
| Authorization tests (401/403) | Anonymous access, non-member access, role checks |
| Business rule tests (422/409/501) | Split sum invariant, debt limits, balance direction |
| Concurrency tests | Race conditions, idempotency replay, deadlock scenarios |
| Regression suite | Newman re-run of full collection |

Run with Newman:
```bash
newman run ExpenseSettlementEngine.postman_collection.json \
  -e ExpenseSettlementEngine.postman_environment.json \
  --reporters cli,json
```

See `docs/testing/README.md` for full setup instructions.

> **Note:** The `tests/` directory exists but currently contains no automated unit/integration test files. The Postman/Newman collection is the primary verification suite.

---

## Deployment

The application is designed for deployment on **Render** as a Node.js web service connected to a managed PostgreSQL instance.

**Production requirements:**
- `NODE_ENV=production`
- `DATABASE_URL` or individual `DB_*` variables pointing to a managed PostgreSQL instance
- `SESSION_SECRET` — a cryptographically random 64-byte hex string
- HTTPS termination at the reverse proxy (the app trusts `X-Forwarded-Proto` via `app.set('trust proxy', 1)`)
- SSL is automatically enabled for the PostgreSQL pool when `NODE_ENV=production`

**Start command:** `npm start` (runs `node src/server.js`)

> Current deployment URL: Not verified in current repository.

---

## Local Development

```bash
# 1. Clone the repository
git clone https://github.com/sohan-30/expense-settlement-engine.git
cd expense-settlement-engine

# 2. Install dependencies
npm install

# 3. Configure environment
cp .env.example .env
# Edit .env with your local PostgreSQL credentials

# 4. Create the database
createdb expense_settlement_engine

# 5. Run migrations (in order)
psql -d expense_settlement_engine -f migrations/001_create_users.sql
psql -d expense_settlement_engine -f migrations/002_create_groups.sql
psql -d expense_settlement_engine -f migrations/003_create_memberships.sql
psql -d expense_settlement_engine -f migrations/004_create_expenses.sql
psql -d expense_settlement_engine -f migrations/005_create_expense_splits.sql
psql -d expense_settlement_engine -f migrations/006_create_settlements.sql
psql -d expense_settlement_engine -f migrations/007_create_idempotency_keys.sql
psql -d expense_settlement_engine -f migrations/008_add_foreign_keys.sql
psql -d expense_settlement_engine -f migrations/009_add_indexes.sql

# 6. Start development server (nodemon auto-reload)
npm run dev

# 7. Or start production server
npm start
```

**Reset database for testing:**
```bash
node reset_db.js
```

---

## Environment Variables

See `.env.example` for the authoritative variable list. Never commit `.env`.

| Variable | Purpose |
|---|---|
| `PORT` | HTTP listen port (default: 3000) |
| `NODE_ENV` | `development` or `production` |
| `DATABASE_URL` | Full PostgreSQL connection string (preferred for Render/Heroku) |
| `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_NAME` | Individual PG params (local dev alternative to DATABASE_URL) |
| `SESSION_SECRET` | express-session signing secret — generate with `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` |
| `SESSION_COOKIE_NAME` | Cookie name (default: `connect.sid`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | Optional Google OAuth credentials |

---

## Project Structure

```
expense-settlement-engine/
├── migrations/           # 9 ordered SQL migration files
├── docs/                 # Implementation plans, testing strategy, coding standards
│   └── testing/          # Bug log, manual test cases, Postman collection plan
├── src/
│   ├── algorithms/       # Pure functions: balanceCalculator, debtSimplifier, splitCalculator
│   ├── config/           # env.js, database.js, passport.js
│   ├── constants/        # roles.js, splitTypes.js, pagination.js
│   ├── controllers/      # HTTP layer: translates req -> service -> res
│   ├── errors/           # AppError hierarchy (ConflictError, ForbiddenError, etc.)
│   ├── middleware/        # authenticate.js, authorize.js, errorHandler.js, setLocals.js
│   ├── page-services/    # SSR data aggregation: dashboard, group tabs
│   ├── repositories/     # All SQL: expense, group, membership, settlement, user, idempotency
│   ├── routes/           # Express routers: auth, group, expense, balance, settlement, pages
│   ├── services/         # Business logic: auth, group, expense, balance, settlement
│   ├── utils/            # email.js (normalization)
│   ├── validators/       # Request body validation middleware
│   ├── views/
│   │   ├── layouts/      # main.ejs shell
│   │   ├── pages/        # auth/, dashboard/, group/ (with tabs/)
│   │   └── partials/     # navbar, head, flash, pagination, group-card, toast-container
│   └── public/
│       ├── css/app.css   # Bootstrap overrides and responsive utilities
│       └── js/
│           ├── app.js    # Global: formatPaise, showToast, pending toast
│           └── modules/  # dashboard.js, expense.js, group.js, settlement.js, theme.js
├── tests/                # Directory exists; no automated unit tests currently
├── .env.example          # Environment variable template
├── package.json          # Node >=18.0.0; scripts: start, dev
├── reset_db.js           # Dev utility: truncate all tables
└── ExpenseSettlementEngine.postman_collection.json
```

---

## Future Improvements

The following are **intentionally deferred** features documented during planning:

- **Move toward reversal-entry based corrections instead of hard deletion** — financial records currently use balance/settlement-guarded deletion in V1
- **PERCENT split type** — validator returns 400 for `PERCENT`; calculator has an extension point comment
- **Google OAuth sign-up** — infrastructure exists; existing local users can sign in with Google, while Google-based account creation is intentionally disabled in V1
- **Ownership transfer** — service throws 501; validator accepts the shape
- **Soft delete for removed members** — currently members are hard-deleted from `memberships`; historical expense/settlement data is preserved because names are stored at write time via JOIN queries
- **GitHub Actions CI** — Newman workflow template documented in `docs/testing/README.md`
- **Migration runner script** — currently migrations are run manually via `psql`
- **Email/password reset** — not implemented in Version 1
