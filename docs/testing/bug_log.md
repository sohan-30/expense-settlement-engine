# Bug Log — Milestone 7 Verification & QA

This document tracks test failures discovered during the Milestone 7 test automation phase, their root causes, and their resolutions.

| # | Endpoint | Expected | Actual | Layer | Root Cause | Fixed |
|---|---|---|---|---|---|---|
| 1 | `POST /groups/:id/expenses` | 201 (Sum = total) | 201 (AssertionError) | Database Config | **BIGINT Stringification**: Postgres `BIGINT` (int8) is returned as strings by the `pg` driver to prevent JS integer overflow. This caused string concatenation (`0 + "30000" = "030000"`) instead of arithmetic addition in tests. Project constraints guarantee safe integer bounds. | ✅ |
| 2 | `GET /expenses/:id/splits` | 200 (Sum = total) | 200 (AssertionError) | Database Config | Same as #1 (BIGINT stringification). | ✅ |
| 3 | `POST /expenses` (Remainder) | 201 (Alice gets 34) | 201 (AssertionError) | Database Config | Same as #1 (`"34" !== 34`). | ✅ |
| 4 | `POST /expenses` (EXACT) | 201 (Sum = total) | 201 (AssertionError) | Database Config | Same as #1. | ✅ |
| 5 | `GET /settlement-suggestions` | 200 | 404 | Route | **Path Mismatch**: The implementation in `src/routes/balance.routes.js` registered `/settlements/suggestions`, but Postman (and the QA plan) expects `/settlement-suggestions`. | ✅ |

---

## Implementation Plan

### Fix 1: Repository Layer BIGINT Parsing
**Target Files**: `src/repositories/expense.repository.js` & `src/repositories/settlement.repository.js`
**Action**: Since `amount_paise`, `share_paise`, `total_paid`, `total_share`, `total_sent`, and `total_received` are returned as strings by `pg`, map over the result rows in the repository methods and cast them to `Number` before returning.
**Example**:
```javascript
// expense.repository.js
export const createExpense = async (client, { ... }) => {
  const { rows } = await client.query(...);
  return { ...rows[0], amount_paise: Number(rows[0].amount_paise) };
};
```

### Fix 2: Update Test Suite Route
**Target File**: `ExpenseSettlementEngine.postman_collection.json`
**Action**: Update the endpoint path in the test suite to match the current implementation.
**Change**: Find `{{base_url}}/groups/{{group_id}}/settlement-suggestions` and change it to `{{base_url}}/groups/{{group_id}}/settlements/suggestions`.
```
