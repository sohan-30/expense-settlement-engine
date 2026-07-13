# Testing Strategy — Expense Settlement Engine

## Overview

This directory contains the complete verification and quality assurance suite for the Expense Settlement Engine backend. The suite covers all six implemented milestones through three complementary testing layers.

---

## Testing Pyramid

```
Level 6 — Regression Suite
  Newman re-runs the full collection on demand or in CI.

Level 5 — Concurrency Tests
  Manual two-tab Postman tests for race conditions and deadlock scenarios.

Level 4 — Business Rule Tests (422 / 409 / 501)
  Financial invariants: split sums, debt limits, balance direction.

Level 3 — Authorization Tests (401 / 403)
  Anonymous access, non-member access, insufficient role.

Level 2 — Validation Tests (400)
  Missing fields, wrong types, format violations, bound checks.

Level 1 — Health Check & Happy Path
  Server alive + complete golden-path user journey.
```

---

## Test Suite Components

| Component | File | Purpose |
|---|---|---|
| Postman Collection | `ExpenseSettlementEngine.postman_collection.json` | Importable collection with all requests, scripts, and assertions |
| Postman Environment | `ExpenseSettlementEngine.postman_environment.json` | Variables: base_url, user IDs, group ID, idempotency keys |
| Manual Test Cases | `docs/testing/manual_api_test_cases.md` | Preconditions, requests, expected responses, DB verification |
| Collection Plan | `docs/testing/postman_collection_plan.md` | Structural documentation of the collection hierarchy |

---

## Quick Start

### 1. Start the Server
```bash
npm run dev
# Server running on http://localhost:3000
```

### 2. Reset the Database (before each run)
```sql
TRUNCATE TABLE users, groups, memberships, expenses, expense_splits,
              settlements, idempotency_keys
RESTART IDENTITY CASCADE;
```

### 3. Import into Postman
- Open Postman → Import → select `ExpenseSettlementEngine.postman_collection.json`
- Import environment → select `ExpenseSettlementEngine.postman_environment.json`
- Activate the environment in the top-right dropdown
- Enable **"Automatically follow redirects"** and **Cookie Jar** in Postman settings

### 4. Run with Collection Runner
- Click the collection → **Run collection**
- Select all folders, set iterations to 1
- Click **Run Expense Settlement Engine**

### 5. Run with Newman (CLI)
```bash
# Install (already in devDependencies)
npm install

# Run full suite
newman run ExpenseSettlementEngine.postman_collection.json \
  -e ExpenseSettlementEngine.postman_environment.json \
  --reporters cli,json \
  --reporter-json-export newman-results.json

# Run regression folder only
newman run ExpenseSettlementEngine.postman_collection.json \
  -e ExpenseSettlementEngine.postman_environment.json \
  --folder "10. Regression Suite"
```

---

## Architecture Validation

Each test maps directly to a design decision made during implementation.

| Design Decision | Test | Verification |
|---|---|---|
| Immutable Ledger | TC-SQL-05 | SQL SELECT — no UPDATE on settlements ever |
| Dynamic Balances | TC-B01, TC-S03 | Balance changes post-settlement; no expense rows updated |
| Zero-Sum Invariant | TC-B01, TC-SQL-06 | Σ netBalance = 0 via Postman + SQL |
| Idempotency | TC-S02 | Same key → 200 with identical cached payload |
| Deadlock Prevention | CT-03 | ORDER BY user_id ASC eliminates circular wait |
| ACID Transaction | CT-01 | Crash simulation: retry finds no ghost processing key |
| EQUAL Remainder | TC-E02 | Alice (lowest userId) gets extra penny in 100 ÷ 3 |

---

## Known Limitations

| Area | Limitation |
|---|---|
| Google OAuth | Cannot be automated in Postman. Requires manual browser flow. See `manual_api_test_cases.md`. |
| Concurrency Tests | Postman Collection Runner is single-threaded. Concurrent tests require two separate Postman windows. |
| Deadlock Scenario | Not reproducible with golden-path data (Alice is always a creditor). Documented as design verification. |
| PERCENT Split | Not implemented in V1. `splitType: "PERCENT"` returns 400. |
| Ownership Transfer | Not implemented in V1. `role: "owner"` returns 501 intentionally. |

---

## GitHub Actions Integration (Future)

```yaml
# .github/workflows/api-tests.yml
name: API Tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:15
        env:
          POSTGRES_DB: expense_settlement_test
          POSTGRES_PASSWORD: postgres
        options: >-
          --health-cmd pg_isready --health-interval 10s
    steps:
      - uses: actions/checkout@v3
      - run: npm install
      - run: node migrate.js  # run migrations
      - run: npm run dev &    # start server
      - run: |
          newman run ExpenseSettlementEngine.postman_collection.json \
            -e ExpenseSettlementEngine.postman_environment.json \
            --reporters cli,junit \
            --reporter-junit-export newman-results.xml
```
