# Manual API Test Cases

**Project:** Expense Settlement Engine  
**Version:** 1.0  
**Testing Strategy:** Pyramid — Health → Happy Path → Validation → Authorization → Business Rules → Concurrency

---

## Prerequisites

### Server
```bash
npm run dev
# Expected: "Server is running in development mode on port 3000"
```

### Database Reset (required before each full run)
```sql
TRUNCATE TABLE users, groups, memberships, expenses, expense_splits,
              settlements, idempotency_keys
RESTART IDENTITY CASCADE;
```

### Postman Setup
- Import `ExpenseSettlementEngine.postman_collection.json`
- Import `ExpenseSettlementEngine.postman_environment.json`
- Set active environment to **Expense Settlement Engine**
- Enable Cookie Jar in Postman settings

---

## Level 1 — Health Check

### TC-H01: Server Health
| | |
|---|---|
| **Method** | GET |
| **URL** | `http://localhost:3000/health` |
| **Auth** | None |
| **Body** | None |
| **Expected Status** | 200 |
| **Expected Response** | `{ "status": "UP", "database": "CONNECTED", "environment": "development" }` |
| **DB Effects** | None |

---

## Level 1 — Authentication Happy Path

### TC-A01: Register Alice
| | |
|---|---|
| **Method** | POST |
| **URL** | `{{base_url}}/auth/register` |
| **Auth** | None |
| **Body** | `{ "name": "Alice", "email": "alice@test.com", "password": "Password1" }` |
| **Expected Status** | 201 |
| **Expected Response** | `{ "user": { "id": 1, "name": "Alice", "email": "alice@test.com" } }` + session cookie |
| **DB Effects** | INSERT into `users` — 1 row |
| **Post-action** | Save `alice_id = response.user.id` |

### TC-A02: Register Bob
| | |
|---|---|
| **Body** | `{ "name": "Bob", "email": "bob@test.com", "password": "Password1" }` |
| **Expected Status** | 201 |
| **Post-action** | Save `bob_id` |

### TC-A03: Register Charlie
| | |
|---|---|
| **Body** | `{ "name": "Charlie", "email": "charlie@test.com", "password": "Password1" }` |
| **Expected Status** | 201 |
| **Post-action** | Save `charlie_id` |

### TC-A04: Register Eve (Non-Member)
| | |
|---|---|
| **Body** | `{ "name": "Eve", "email": "eve@test.com", "password": "Password1" }` |
| **Expected Status** | 201 |
| **Post-action** | Save `eve_id` — Eve is NEVER added to the group |

### TC-A05: Login Alice
| | |
|---|---|
| **Method** | POST |
| **URL** | `{{base_url}}/auth/login` |
| **Body** | `{ "email": "alice@test.com", "password": "Password1" }` |
| **Expected Status** | 200 |
| **Expected Response** | `{ "user": { "id": 1, "name": "Alice" } }` |
| **DB Effects** | None (session created in memory / session store) |
| **Note** | Postman Cookie Jar captures `connect.sid` automatically |

### TC-A06: Session Alive
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/auth/me` |
| **Auth** | Cookie (automatic) |
| **Expected Status** | 200 |
| **Expected Response** | `{ "user": { "email": "alice@test.com" } }` |

### TC-A07: Logout
| | |
|---|---|
| **Method** | POST |
| **URL** | `{{base_url}}/auth/logout` |
| **Expected Status** | 200 |
| **DB Effects** | Session destroyed |

### TC-A08: Session Invalidated
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/auth/me` |
| **Expected Status** | 401 |
| **Note** | Same cookie is now invalid |

---

## Level 1 — Groups & Members Happy Path

*(Login as Alice before all group tests)*

### TC-G01: Create Group
| | |
|---|---|
| **Method** | POST |
| **URL** | `{{base_url}}/groups` |
| **Body** | `{ "name": "Weekend Trip" }` |
| **Expected Status** | 201 |
| **Expected Response** | `{ "group": { "id": 1, "name": "Weekend Trip" }, "membership": { "role": "owner" } }` |
| **DB Effects** | INSERT `groups` (1 row), INSERT `memberships` (Alice as owner) |
| **Post-action** | Save `group_id = response.group.id` |

### TC-G02: List Groups
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/groups` |
| **Expected Status** | 200 |
| **Expected Response** | Array containing "Weekend Trip" with Alice's role |

### TC-G03: Get Group
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/groups/{{group_id}}` |
| **Expected Status** | 200 |

### TC-G04: Update Group Name
| | |
|---|---|
| **Method** | PATCH |
| **URL** | `{{base_url}}/groups/{{group_id}}` |
| **Body** | `{ "name": "Weekend Trip (Updated)" }` |
| **Expected Status** | 200 |
| **DB Effects** | UPDATE `groups` name |

### TC-G05: Add Bob (admin)
| | |
|---|---|
| **Method** | POST |
| **URL** | `{{base_url}}/groups/{{group_id}}/members` |
| **Body** | `{ "userId": {{bob_id}}, "role": "admin" }` |
| **Expected Status** | 201 |
| **DB Effects** | INSERT `memberships` (Bob, admin) |

### TC-G06: Add Charlie (member)
| | |
|---|---|
| **Body** | `{ "userId": {{charlie_id}}, "role": "member" }` |
| **Expected Status** | 201 |

### TC-G07: List Members
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/groups/{{group_id}}/members` |
| **Expected Status** | 200 |
| **Expected Response** | Array of 3 members: Alice (owner), Bob (admin), Charlie (member) |

---

## Level 1 — Expenses Happy Path

### TC-E01: Create EQUAL Expense — ₹900
| | |
|---|---|
| **Method** | POST |
| **URL** | `{{base_url}}/groups/{{group_id}}/expenses` |
| **Body** | `{ "description": "Dinner", "amountPaise": 90000, "splitType": "EQUAL", "paidBy": {{alice_id}}, "participants": [{"userId": {{alice_id}}}, {"userId": {{bob_id}}}, {"userId": {{charlie_id}}}] }` |
| **Expected Status** | 201 |
| **Expected Splits** | Alice 30000, Bob 30000, Charlie 30000 |
| **DB Effects** | INSERT `expenses` (1 row), INSERT `expense_splits` (3 rows) |
| **Verification** | `SELECT SUM(share_paise) FROM expense_splits WHERE expense_id = 1` → 90000 |

### TC-E02: Create EQUAL Expense — Remainder Case (₹100)
| | |
|---|---|
| **Body** | `{ "description": "Coffee", "amountPaise": 100, "splitType": "EQUAL", "paidBy": {{alice_id}}, "participants": [{"userId": {{alice_id}}}, {"userId": {{bob_id}}}, {"userId": {{charlie_id}}}] }` |
| **Expected Status** | 201 |
| **Algorithm** | `baseShare = ⌊100/3⌋ = 33`, `remainder = 1`. Sorted by userId ASC: Alice (id=1) gets **34**, Bob gets **33**, Charlie gets **33** |
| **Expected Splits** | Alice 34, Bob 33, Charlie 33 |
| **Verification** | Sum = 100 ✅ |

### TC-E03: Create EXACT Expense — ₹200 (Bob pays)
| | |
|---|---|
| **Body** | `{ "description": "Taxi", "amountPaise": 20000, "splitType": "EXACT", "paidBy": {{bob_id}}, "participants": [{"userId": {{bob_id}}, "sharePaise": 5000}, {"userId": {{charlie_id}}, "sharePaise": 15000}] }` |
| **Expected Status** | 201 |
| **Note** | Alice not in participants — paidBy and participants are orthogonal |
| **Verification** | `SELECT SUM(share_paise) FROM expense_splits WHERE expense_id = 3` → 20000 |

### TC-E04–E06: Read Expenses
| | |
|---|---|
| **GET /expenses** | Expected: 200, pagination object, expenses array |
| **GET /expenses/:id** | Expected: 200, correct expense |
| **GET /expenses/:id/splits** | Expected: 200, splits array with correct sums |

### TC-E07: Create Charlie's Expense (for delete test)
| | |
|---|---|
| **Actor** | Login as Charlie |
| **Body** | `{ "description": "Snacks", "amountPaise": 5000, "splitType": "EQUAL", "paidBy": {{charlie_id}}, "participants": [{"userId": {{charlie_id}}}] }` |
| **Post-action** | Save `charlie_expense_id` |

### TC-E08: Member Deletes Own Expense ✅
| | |
|---|---|
| **Actor** | Charlie |
| **Method** | DELETE |
| **URL** | `{{base_url}}/groups/{{group_id}}/expenses/{{charlie_expense_id}}` |
| **Expected Status** | 200 |
| **Expected Response** | `{ "message": "Expense deleted." }` |
| **DB Effects** | DELETE `expenses`, CASCADE deletes `expense_splits` |

### TC-E09: Admin Deletes Member Expense ✅
| | |
|---|---|
| **Actor** | Bob (admin) |
| **URL** | `{{base_url}}/groups/{{group_id}}/expenses/{{expense_id_remainder}}` |
| **Expected Status** | 200 |

---

## Level 1 — Balance Engine

### TC-B01: Compute Balances (Mathematical Verification)
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/groups/{{group_id}}/balances` |
| **Expected Status** | 200 |

**Expected Balance Values:**
*(After E01, E02, E03 — before any settlement)*

| User | Paid | Share | Net Balance |
|---|---|---|---|
| Alice | 90,034 | 30,034 | +60,000 |
| Bob | 20,000 | 35,033 | -15,033 |
| Charlie | 0 | 44,933 | -44,967 |
| **Σ** | | | **0** |

> Note: E01 (90000) + E02 (100) split equally = Alice 30034, Bob 30033, Charlie 30033. E03 EXACT: Bob 5000, Charlie 15000. Final: Alice share = 30034, Bob = 35033, Charlie = 45033. Alice net = 90034 - 30034 = +60000. Bob = 20000 - 35033 = -15033. Charlie = 0 - 45033 = -45033. Σ = 0 ✅

**Assertions:**
- `Σ(netBalance) = 0`
- Alice `netBalance > 0`
- Bob `netBalance < 0`
- Charlie `netBalance < 0`

### TC-B02: Settlement Suggestions
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/groups/{{group_id}}/settlement-suggestions` |
| **Expected Status** | 200 |
| **Assertions** | All amounts > 0, all fromUserId ≠ toUserId |
| **Manual Verification** | Apply all suggestions as settlements → GET /balances → all netBalance = 0 |

---

## Level 1 — Settlements Happy Path

### TC-S01: Create Settlement
| | |
|---|---|
| **Actor** | Bob |
| **Method** | POST |
| **URL** | `{{base_url}}/groups/{{group_id}}/settlements` |
| **Headers** | `X-Idempotency-Key: <generate new UUID>` |
| **Body** | `{ "toUserId": {{alice_id}}, "amountPaise": 5000 }` |
| **Expected Status** | 201 |
| **Expected Response** | `{ "settlement": { "id": 1, "fromUserId": {{bob_id}}, "toUserId": {{alice_id}}, "amountPaise": 5000 } }` |
| **DB Effects** | INSERT `idempotency_keys` (status=processing → completed), INSERT `settlements` |
| **Post-action** | Save `settlement_id`, save idempotency key |

### TC-S02: Idempotent Replay
| | |
|---|---|
| **Headers** | Same `X-Idempotency-Key` as TC-S01 |
| **Body** | Same body |
| **Expected Status** | **200** (not 201) |
| **Expected Response** | Identical JSON to TC-S01 response |
| **DB Effects** | None — cached response returned |
| **Architecture Note** | Validates the Stripe-style idempotency contract |

### TC-S03: Verify Balances Post-Settlement
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/groups/{{group_id}}/balances` |
| **Assertions** | `Σ = 0`, Bob.netBalance changed by 5000 |

### TC-S04: List Settlements
| | |
|---|---|
| **Method** | GET |
| **URL** | `{{base_url}}/groups/{{group_id}}/settlements` |
| **Expected Status** | 200 |
| **Expected Response** | `{ "settlements": [{ "amountPaise": 5000, ... }], "total": 1 }` |

---

## Level 2 — Validation Tests (400)

### TC-V01: Register — Password Too Short
| | |
|---|---|
| **Body** | `{ "name": "Test", "email": "test@test.com", "password": "abc" }` |
| **Expected** | 400, `errors[0].field === "password"` |

### TC-V02: Register — Password No Digit
| | |
|---|---|
| **Body** | `{ ..., "password": "alllletters" }` |
| **Expected** | 400, message mentions digit requirement |

### TC-V03: Register — Invalid Email
| | |
|---|---|
| **Body** | `{ ..., "email": "notanemail" }` |
| **Expected** | 400, `errors[0].field === "email"` |

### TC-V04: Register — Empty Body
| | |
|---|---|
| **Body** | `{}` |
| **Expected** | 400, multiple errors |

### TC-V05: Create Group — Empty Name
| | |
|---|---|
| **Body** | `{ "name": "" }` |
| **Expected** | 400 |

### TC-V06: Create Group — Name Too Long
| | |
|---|---|
| **Body** | `{ "name": "aaaa...a" }` (101 chars) |
| **Expected** | 400 |

### TC-V07: Create Expense — Zero Amount
| | |
|---|---|
| **Body** | `{ ..., "amountPaise": 0 }` |
| **Expected** | 400 |

### TC-V08: Create Expense — Float Amount
| | |
|---|---|
| **Body** | `{ ..., "amountPaise": 1.5 }` |
| **Expected** | 400 |

### TC-V09: Create Expense — Invalid Split Type
| | |
|---|---|
| **Body** | `{ ..., "splitType": "PERCENT" }` |
| **Expected** | 400, mentions valid values |

### TC-V10: List Expenses — Limit Exceeded
| | |
|---|---|
| **URL** | `{{base_url}}/groups/{{group_id}}/expenses?limit=999` |
| **Expected** | 400 |

### TC-V11: Create Settlement — No Header
| | |
|---|---|
| **Headers** | (omit X-Idempotency-Key) |
| **Expected** | 400, "X-Idempotency-Key header is required" |

### TC-V12: Create Settlement — Bad UUID
| | |
|---|---|
| **Headers** | `X-Idempotency-Key: not-a-uuid` |
| **Expected** | 400, "must be a valid UUID" |

### TC-V13: Create Settlement — Zero Amount
| | |
|---|---|
| **Body** | `{ "toUserId": {{alice_id}}, "amountPaise": 0 }` |
| **Expected** | 400 |

### TC-V14: Create Settlement — Self-Settlement
| | |
|---|---|
| **Actor** | Alice |
| **Body** | `{ "toUserId": {{alice_id}}, "amountPaise": 1000 }` |
| **Expected** | 400, "Cannot record a settlement with yourself" |

---

## Level 3 — Authorization Tests (401/403)

### TC-AU01: No Cookie — GET /auth/me
| | |
|---|---|
| **Precondition** | Clear cookies / use fresh Postman tab |
| **Expected** | 401 |

### TC-AU02: No Cookie — GET /groups
| | |
|---|---|
| **Expected** | 401 |

### TC-AU03: Eve (non-member) — GET Group
| | |
|---|---|
| **Actor** | Login as Eve |
| **URL** | `{{base_url}}/groups/{{group_id}}` |
| **Expected** | 403 — IDOR-safe (confirms no group enumeration) |

### TC-AU04: Eve (non-member) — POST Expense
| | |
|---|---|
| **Actor** | Eve |
| **Expected** | 403 |

### TC-AU05: Charlie (member) — POST Add Member
| | |
|---|---|
| **Actor** | Charlie (member role — insufficient for add) |
| **Expected** | 403 |

### TC-AU06: Charlie (member) — DELETE Member
| | |
|---|---|
| **Actor** | Charlie |
| **URL** | `/groups/{{group_id}}/members/{{bob_id}}` |
| **Expected** | 403 |

### TC-AU07: Charlie — Delete Another's Expense
| | |
|---|---|
| **Actor** | Charlie |
| **URL** | `/groups/{{group_id}}/expenses/{{expense_id_equal}}` (Alice's) |
| **Expected** | 403, "You can only delete expenses you paid for" |

---

## Level 4 — Business Rule Tests (409/422/501)

### TC-BR01: Duplicate Email Registration
| | |
|---|---|
| **Body** | `{ "email": "alice@test.com", ... }` |
| **Expected** | 409, "Email already registered" |

### TC-BR02: Wrong Password Login
| | |
|---|---|
| **Body** | `{ "email": "alice@test.com", "password": "WrongPass1" }` |
| **Expected** | 401 |

### TC-BR03: Add Member With `role: "owner"` (Intentional V1 Limit)
| | |
|---|---|
| **Body** | `{ "userId": {{eve_id}}, "role": "owner" }` |
| **Expected** | 501, "Ownership transfer is not supported in Version 1" |

### TC-BR04: Remove Group Owner
| | |
|---|---|
| **Actor** | Bob (admin) |
| **URL** | `/groups/{{group_id}}/members/{{alice_id}}` |
| **Expected** | 403, "The group owner cannot be removed" |

### TC-BR05: Add Duplicate Member
| | |
|---|---|
| **Body** | `{ "userId": {{bob_id}}, "role": "member" }` (Bob already added) |
| **Expected** | 409, "User is already a member" |

### TC-BR06: EXACT Split Sum Mismatch
| | |
|---|---|
| **Body** | `{ "amountPaise": 10000, "splitType": "EXACT", "participants": [{"userId": {{alice_id}}, "sharePaise": 3000}] }` (sum 3000 ≠ 10000) |
| **Expected** | 422, mentions expected vs actual sum |

### TC-BR07: paidBy Not in Group
| | |
|---|---|
| **Body** | `{ "paidBy": {{eve_id}}, ... }` |
| **Expected** | 403, "paidBy user is not a member" |

### TC-BR08: Participant Not in Group
| | |
|---|---|
| **Body** | `{ "participants": [{"userId": {{eve_id}}}], ... }` |
| **Expected** | 403, "is not a member" |

### TC-BR09: Duplicate Participant
| | |
|---|---|
| **Body** | `{ "participants": [{"userId": {{bob_id}}}, {"userId": {{bob_id}}}], ... }` |
| **Expected** | 409, "Participant appears more than once" |

### TC-BR10: Settle With No Debt (Creditor Settles)
| | |
|---|---|
| **Actor** | Alice (she is a creditor, netBalance > 0) |
| **Body** | `{ "toUserId": {{bob_id}}, "amountPaise": 1000 }` |
| **Expected** | 422, "You do not have an outstanding debt" |

### TC-BR11: Settle Amount Exceeds Debt
| | |
|---|---|
| **Actor** | Bob |
| **Body** | `{ "toUserId": {{alice_id}}, "amountPaise": 999999 }` |
| **Expected** | 422, mentions debt limit |

### TC-BR12: Settle With Debtor (No Credit on Recipient)
| | |
|---|---|
| **Actor** | Bob |
| **Body** | `{ "toUserId": {{charlie_id}}, "amountPaise": 1000 }` (Charlie also has negative balance) |
| **Expected** | 422, "The recipient does not have an outstanding credit" |

### TC-BR13: Idempotency Key Reuse — Different Payload
| | |
|---|---|
| **Headers** | `X-Idempotency-Key: {{idempotency_key_fixed}}` (first, use a small amount) |
| **Second Request** | Same key, different `amountPaise` |
| **Expected** | 409, "Idempotency key reused with a different request payload" |

### TC-BR14: Update Role to Owner (Intentional V1 Limit)
| | |
|---|---|
| **Method** | PATCH |
| **URL** | `/groups/{{group_id}}/members/{{bob_id}}` |
| **Body** | `{ "role": "owner" }` |
| **Expected** | 501 |

---

## Level 5 — Concurrency Tests (Manual)

### CT-01: Duplicate Idempotency Key — Concurrent Race
```
Setup:
  - Two separate Postman tabs, both logged in as Bob.
  - One shared idempotency key UUID.

Procedure:
  1. Paste same UUID in both tabs.
  2. Prepare identical POST /settlements requests.
  3. Click Send in Tab 1, immediately Send in Tab 2.

Expected:
  - First to complete: 201 Created
  - Second:           409 Conflict ("already being processed")

Implementation note:
  UNIQUE constraint on idempotency_keys triggers 23505.
  settlement.service.js catches 23505, re-fetches the row,
  branches by status=processing → ConflictError → 409.
```

### CT-02: Concurrent Settlements — Same User, Different Keys
```
Setup:
  - Two Postman tabs, both as Bob.
  - Different idempotency keys (generate with $guid).

Procedure:
  Send simultaneously: Bob → Alice, same amount.

Expected:
  One transaction acquires the membership row locks first
  (SELECT FOR UPDATE ORDER BY user_id ASC). The second
  waits until the first commits, then recomputes balances
  against the latest committed state. Depending on Bob's
  remaining debt after the first settles:
    - If debt remains sufficient: second returns 201.
    - If debt is exhausted or insufficient: second returns 422.

Architecture note:
  This demonstrates TOCTOU protection. Balance validation
  runs inside the lock window on the latest committed state.
```

### CT-03: Deadlock Prevention (Design Verification)
```
Note: Not reproducible with golden-path data because
Alice is always a creditor. Included as a design
verification scenario.

Theoretical setup:
  Alice owes Bob 1000 paise, and Bob owes Alice 1000 paise.
  Without ORDER BY:
    T1 (Bob→Alice): lock Bob=2, try lock Alice=1
    T2 (Alice→Bob): lock Alice=1, try lock Bob=2
    → Circular wait → deadlock.

Our prevention:
  SELECT FOR UPDATE ORDER BY user_id ASC forces both T1 and T2
  to attempt locks in the same order (user_id=1 first, then user_id=2).
  One acquires both locks; the other waits linearly.
  Coffman's circular-wait condition eliminated → no deadlock.
```

---

## Google OAuth Manual Test

```
Precondition: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET set in .env

Procedure:
  1. Open browser: GET http://localhost:3000/auth/google
  2. Google redirects to consent screen.
  3. Accept consent.
  4. Verify redirect to /auth/google/callback.
  5. GET http://localhost:3000/auth/me
     Expected: 200, user with Google-derived name and email.

Note on OAuth and local accounts:
  Current implementation treats Google OAuth and local registration as
  separate authentication flows. If the same email already exists through
  another authentication method, behavior depends on the user-linking
  strategy and should be verified during manual testing.
```

---

## Database Verification Checklist

After running the full golden path, verify these SQL queries:

### ✅ Check 1: All users registered
```sql
SELECT id, name, email FROM users ORDER BY id;
-- Expected: 4 rows (Alice, Bob, Charlie, Eve)
```

### ✅ Check 2: Group membership correct
```sql
SELECT u.name, m.role FROM memberships m
JOIN users u ON m.user_id = u.id WHERE m.group_id = 1;
-- Expected: Alice=owner, Bob=admin, Charlie=member
```

### ✅ Check 3: Split invariant — no discrepancy (must return 0 rows)
```sql
SELECT e.id, e.amount_paise, SUM(es.share_paise) AS split_sum
FROM expenses e JOIN expense_splits es ON e.id = es.expense_id
GROUP BY e.id, e.amount_paise
HAVING e.amount_paise != SUM(es.share_paise);
-- Expected: 0 rows
```

### ✅ Check 4: Idempotency keys completed
```sql
SELECT key, status, response_body IS NOT NULL AS has_response
FROM idempotency_keys;
-- Expected: All status='completed', all has_response=true
```

### ✅ Check 5: Settlements immutable (no updates)
```sql
SELECT id, from_user, to_user, amount_paise, created_at FROM settlements;
-- Expected: 1 row, created_at unchanged
```

### ✅ Check 6: Balance zero-sum invariant
```sql
WITH
paid     AS (SELECT paid_by AS uid, SUM(amount_paise) AS v FROM expenses WHERE group_id=1 GROUP BY paid_by),
owed     AS (SELECT es.user_id AS uid, SUM(share_paise) AS v FROM expense_splits es JOIN expenses e ON es.expense_id=e.id WHERE e.group_id=1 GROUP BY es.user_id),
sent     AS (SELECT from_user AS uid, SUM(amount_paise) AS v FROM settlements WHERE group_id=1 GROUP BY from_user),
received AS (SELECT to_user AS uid, SUM(amount_paise) AS v FROM settlements WHERE group_id=1 GROUP BY to_user)
SELECT SUM(
  COALESCE(p.v,0) - COALESCE(o.v,0) + COALESCE(r.v,0) - COALESCE(s.v,0)
) AS sigma
FROM paid p
FULL OUTER JOIN owed o ON p.uid=o.uid
FULL OUTER JOIN sent s ON p.uid=s.uid
FULL OUTER JOIN received r ON p.uid=r.uid;
-- Expected: 0
```
