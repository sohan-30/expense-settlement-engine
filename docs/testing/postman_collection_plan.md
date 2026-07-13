# Postman Collection Plan

## Collection: Expense Settlement Engine

**Postman Format:** v2.1  
**File:** `ExpenseSettlementEngine.postman_collection.json`  
**Environment:** `ExpenseSettlementEngine.postman_environment.json`

---

## Folder Structure

| # | Folder | Requests | Level |
|---|---|---|---|
| 00 | Health | 1 | L1 |
| 01 | Authentication — Happy Path | 8 | L1 |
| 02 | Groups & Members — Happy Path | 8 | L1 |
| 03 | Expenses — Happy Path | 9 | L1 |
| 04 | Balance Engine — Math | 2 | L1 |
| 05 | Settlements — Happy Path | 4 | L1 |
| 06 | Validation Tests | 14 | L2 |
| 07 | Authorization Tests | 7 | L3 |
| 08 | Business Rule Tests | 14 | L4 |
| 09 | Concurrency Tests | (Manual) | L5 |
| 10 | Regression Suite | (Runner) | L6 |
| **Total** | | **67 requests** | |

---

## Environment Variables

### Static Variables (Set Once)

| Key | Value | Notes |
|---|---|---|
| `base_url` | `http://localhost:3000` | Change for staging/production |
| `alice_email` | `alice@test.com` | |
| `alice_password` | `Password1` | |
| `bob_email` | `bob@test.com` | |
| `bob_password` | `Password1` | |
| `charlie_email` | `charlie@test.com` | |
| `charlie_password` | `Password1` | |
| `eve_email` | `eve@test.com` | Non-member — never added to group |
| `eve_password` | `Password1` | |
| `idempotency_key_fixed` | `550e8400-e29b-41d4-a716-446655440000` | For replay test only |

### Dynamic Variables (Auto-Extracted by Tests)

| Key | Extracted By | Used By |
|---|---|---|
| `alice_id` | Register Alice (201) | Create Group, Add Members, Expenses, Settlements |
| `bob_id` | Register Bob (201) | Add Bob, Expenses, Settlements |
| `charlie_id` | Register Charlie (201) | Add Charlie, Expenses |
| `eve_id` | Register Eve (201) | Authorization tests (non-member) |
| `group_id` | Create Group (201) | All group-scoped requests |
| `expense_id_equal` | Create EQUAL Expense (201) | GET Expense, GET Splits |
| `expense_id_remainder` | Create EQUAL Remainder Expense (201) | Split sum assertion |
| `expense_id_exact` | Create EXACT Expense (201) | GET Expense |
| `charlie_expense_id` | Create Charlie Expense (201) | Delete own expense test |
| `settlement_id` | Create Settlement (201) | Replay test, List Settlements |
| `idempotency_key` | Pre-request script (`$guid`) | Settlement creation |

---

## Request Specifications

### Folder 00 — Health

#### GET /health
- No auth, no body
- **Tests:** Status 200, `status === "UP"`, `database === "CONNECTED"`

---

### Folder 01 — Authentication

#### POST Register Alice
- `POST {{base_url}}/auth/register`
- Body: `{ "name": "Alice", "email": "{{alice_email}}", "password": "{{alice_password}}" }`
- **Tests:** Status 201, extract `alice_id`
- **Post-script:** `pm.environment.set("alice_id", pm.response.json().user.id)`

#### POST Register Bob
- Same pattern, extracts `bob_id`

#### POST Register Charlie
- Same pattern, extracts `charlie_id`

#### POST Register Eve
- Same pattern, extracts `eve_id`
- Note: Eve is never added to the group

#### POST Login Alice
- `POST {{base_url}}/auth/login`
- Body: `{ "email": "{{alice_email}}", "password": "{{alice_password}}" }`
- **Tests:** Status 200, cookie set automatically by Postman Cookie Jar
- Note: Session cookie is managed automatically — no manual extraction needed

#### GET /auth/me (session alive)
- **Tests:** Status 200, `user.email === alice_email`

#### POST Logout Alice
- **Tests:** Status 200

#### GET /auth/me (after logout)
- **Tests:** Status 401

---

### Folder 02 — Groups & Members

#### POST Login Alice (re-auth)
- Re-establishes session after logout test

#### POST Create Group
- `POST {{base_url}}/groups`
- Body: `{ "name": "Weekend Trip" }`
- **Tests:** Status 201, extract `group_id`, `membership.role === "owner"`
- **Post-script:** `pm.environment.set("group_id", pm.response.json().group.id)`

#### GET /groups
- **Tests:** Status 200, array contains the created group

#### GET /groups/:groupId
- `GET {{base_url}}/groups/{{group_id}}`
- **Tests:** Status 200, `group.name === "Weekend Trip"`

#### PATCH /groups/:groupId
- Body: `{ "name": "Weekend Trip (Updated)" }`
- **Tests:** Status 200, `group.name === "Weekend Trip (Updated)"`

#### POST Add Bob (admin)
- `POST {{base_url}}/groups/{{group_id}}/members`
- Body: `{ "userId": {{bob_id}}, "role": "admin" }`
- **Tests:** Status 201

#### POST Add Charlie (member)
- Body: `{ "userId": {{charlie_id}}, "role": "member" }`
- **Tests:** Status 201

#### GET /groups/:groupId/members
- **Tests:** Status 200, 3 members returned (Alice, Bob, Charlie)

---

### Folder 03 — Expenses

#### POST Create EQUAL Expense (₹900)
- `POST {{base_url}}/groups/{{group_id}}/expenses`
- Body:
```json
{
  "description": "Dinner",
  "amountPaise": 90000,
  "splitType": "EQUAL",
  "paidBy": {{alice_id}},
  "participants": [
    { "userId": {{alice_id}} },
    { "userId": {{bob_id}} },
    { "userId": {{charlie_id}} }
  ]
}
```
- **Tests:** Status 201, extract `expense_id_equal`, split sum assertion

#### POST Create EQUAL Expense — Remainder Case (₹100)
- `amountPaise: 100`, 3 participants
- **Tests:** Status 201, split sum = 100, Alice gets 34 (lowest userId), Bob and Charlie get 33

#### POST Create EXACT Expense (₹200)
- paidBy: Bob, splits: `[{userId: bob_id, sharePaise: 5000}, {userId: charlie_id, sharePaise: 15000}]`
- **Tests:** Status 201, extract `expense_id_exact`

#### GET /expenses (paginated)
- `GET {{base_url}}/groups/{{group_id}}/expenses`
- **Tests:** Status 200, `pagination.total >= 3`

#### GET /expenses/:expenseId
- **Tests:** Status 200, correct expense fields

#### GET /expenses/:expenseId/splits
- **Tests:** Status 200, splits array non-empty, sum matches total

#### POST Create Charlie Expense (for delete test)
- Login as Charlie first
- **Tests:** Status 201, extract `charlie_expense_id`

#### DELETE Expense — Member Deletes Own
- Charlie deletes `{{charlie_expense_id}}`
- **Tests:** Status 200, `message === "Expense deleted."`

#### DELETE Expense — Admin Deletes Member Expense
- Login as Bob, delete Alice's `{{expense_id_remainder}}`
- **Tests:** Status 200

---

### Folder 04 — Balance Engine

#### GET /balances
- `GET {{base_url}}/groups/{{group_id}}/balances`
- **Tests:**
  - Status 200
  - Σ netBalance === 0
  - Alice.netBalance > 0 (creditor)
  - Bob.netBalance < 0 (debtor)
  - Charlie.netBalance < 0 (debtor)

#### GET /settlement-suggestions
- **Tests:**
  - Status 200
  - All suggestion amounts > 0
  - All fromUserId ≠ toUserId
  - Save `suggestion_count` to environment

---

### Folder 05 — Settlements

#### POST Create Settlement (Bob → Alice, 5000 paise)
- `POST {{base_url}}/groups/{{group_id}}/settlements`
- **Pre-request:** `pm.environment.set("idempotency_key", pm.variables.replaceIn('{{$guid}}'))`
- Header: `X-Idempotency-Key: {{idempotency_key}}`
- Body: `{ "toUserId": {{alice_id}}, "amountPaise": 5000 }`
- **Tests:** Status 201, extract `settlement_id`, verify `amountPaise === 5000`

#### POST Idempotent Replay
- Same request, same `{{idempotency_key}}`
- **Tests:** Status 200 (not 201), `settlement.id === {{settlement_id}}`

#### GET /balances (post-settlement)
- **Tests:** Σ = 0, Bob.netBalance === -20000

#### GET /settlements
- **Tests:** Status 200, `settlements[0].amountPaise === 5000`

---

### Folder 06 — Validation Tests (14 requests)

All return **400**. Each test asserts status code and error structure.

| Request | Body / Header | Assertion |
|---|---|---|
| Register — short password | `password: "abc"` | 400, `errors[0].field === "password"` |
| Register — no digit | `password: "alllletters"` | 400 |
| Register — invalid email | `email: "notanemail"` | 400 |
| Register — empty body | `{}` | 400 |
| Create Group — empty name | `{ "name": "" }` | 400 |
| Create Group — name > 100 | `{ "name": "x".repeat(101) }` | 400 |
| Create Expense — amount 0 | `amountPaise: 0` | 400 |
| Create Expense — float | `amountPaise: 1.5` | 400 |
| Create Expense — bad splitType | `splitType: "PERCENT"` | 400 |
| List Expenses — limit=999 | `?limit=999` | 400 |
| Create Settlement — no header | (omit X-Idempotency-Key) | 400 |
| Create Settlement — bad UUID | `X-Idempotency-Key: not-a-uuid` | 400 |
| Create Settlement — amount 0 | `amountPaise: 0` | 400 |
| Create Settlement — self | `toUserId: {{alice_id}}` (as Alice) | 400 |

---

### Folder 07 — Authorization Tests (7 requests)

| Request | Actor | Expected |
|---|---|---|
| GET /auth/me | No cookie | 401 |
| GET /groups | No cookie | 401 |
| GET /groups/{{group_id}} | Eve (non-member) | 403 |
| POST /groups/{{group_id}}/expenses | Eve (non-member) | 403 |
| POST /groups/{{group_id}}/members | Charlie (member) | 403 |
| DELETE /members/{{bob_id}} | Charlie (member) | 403 |
| DELETE expense — other member's | Charlie deletes Alice's expense | 403 |

---

### Folder 08 — Business Rule Tests (14 requests)

| Request | Trigger | Expected |
|---|---|---|
| Register same email | Alice's email repeated | 409 |
| Login wrong password | Wrong password | 401 |
| Add member with `role: "owner"` | Ownership transfer | 501 |
| Remove group owner | Target is Alice | 403 |
| Add Bob again | Already a member | 409 |
| EXACT split sum mismatch | `sharePaise` total ≠ `amountPaise` | 422 |
| paidBy not in group | Eve's ID | 403 |
| Participant not in group | Eve's ID | 403 |
| Duplicate participant | Same userId twice | 409 |
| Settle with no debt | Alice settles (she's a creditor) | 422 |
| Settle > debt | Bob settles 999999 paise | 422 |
| Settle with debtor | Bob settles with Charlie (Charlie has no credit) | 422 |
| Same key, different payload | Same UUID, different amount | 409 |
| Update role to owner | PATCH /members/:uid `role: "owner"` | 501 |

---

## Test Script Patterns

### Variable Extraction
```javascript
// In Tests tab after a 201 response
var json = pm.response.json();
pm.environment.set("group_id", json.group.id);
```

### Status + Schema Assertion
```javascript
pm.test("Status 201", () => pm.response.to.have.status(201));
pm.test("Has group.id", () => pm.expect(pm.response.json().group).to.have.property("id"));
```

### Zero-Sum Balance Assertion
```javascript
pm.test("Σ netBalance === 0", () => {
    var sum = pm.response.json().balances.reduce((s, b) => s + b.netBalance, 0);
    pm.expect(sum).to.equal(0);
});
```

### Idempotency Key Generation (Pre-request)
```javascript
pm.environment.set("idempotency_key", pm.variables.replaceIn('{{$guid}}'));
```
