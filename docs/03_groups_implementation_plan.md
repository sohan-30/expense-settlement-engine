# Groups & Memberships Implementation Plan — Milestone 3
**Status:** Awaiting Approval  
**Version:** 1

---

## 1. Domain Analysis

### What is a Group?
A Group is a financial boundary. It is the context within which expenses are created, splits are calculated, balances are derived, and settlements are executed. A group has a name, a creator (`created_by`), and a lifecycle that begins when the owner creates it. Without a group, no financial operations exist. The Group is the **Aggregate Root** of the financial domain.

### What is a Membership?
A Membership is the relationship between a User and a Group, enriched with a **role** (`owner`, `admin`, `member`) and a timestamp (`joined_at`). It is not simply a foreign key junction — it is a **first-class domain entity** that carries authorization context and lifecycle semantics.

### Why Membership is its own entity (not just a join table)
A bare junction table (`group_id`, `user_id`) answers "is this user in this group?". Our `memberships` table answers three additional questions:
1. **What is their role?** — drives RBAC for every operation.
2. **When did they join?** — auditable history.
3. **Can they be removed?** — the `owner` role is an invariant, not just a value.

Treating memberships as a first-class entity means the service layer can own lifecycle rules (e.g., "owner cannot be removed") without those rules leaking into middleware or SQL.

### Aggregate Root
`Group` is the Aggregate Root. All membership operations are scoped under a group (`/groups/:groupId/members`). You cannot create a membership without a group. You cannot update a membership role without knowing which group it belongs to. The group is the boundary of consistency.

### Entity Ownership
- `groups.created_by` → the owner at creation time. Stored for audit. The **authoritative ownership** is `memberships.role = 'owner'`, not `groups.created_by`. (In a future ownership transfer, `created_by` would remain unchanged while the membership row is updated.)
- `memberships` → owned by both `users` and `groups`. A user can belong to many groups. A group can have many members. The membership row is the edge between them.

### Lifecycle
```
Group: [created] → [has members] → [all balances settled] → [deleted (future)]
Membership: [created as 'owner'] → [member added] → [role updated] → [member removed]
                                                                    ↑
                                             Blocked if member has non-zero balance (future)
```

---

## 2. Business Invariants

### Classification Legend
- **Database** — enforced by schema constraints (CHECK, UNIQUE, FK, NOT NULL). Guaranteed even if the application layer is bypassed.
- **Service** — enforced in the service layer within a transaction. Cannot be expressed as a DB constraint (cross-row logic, business semantics).
- **Future Module** — placeholder exists in the service; implementation deferred to the Balance Engine module.

| # | Invariant | Layer | Reason |
|---|---|---|---|
| INV-G1 | Group name must not be blank or whitespace-only | **Database** | `CHECK(length(trim(name)) > 0)` in migration 002 |
| INV-G2 | `groups.created_by` must reference a valid user | **Database** | FK constraint `fk_groups_created_by` |
| INV-M1 | A user cannot be a member of the same group twice | **Database** | `UNIQUE(group_id, user_id)` on memberships |
| INV-M2 | Role must be one of `owner`, `admin`, `member` | **Database** | `CHECK(role IN (...))` on memberships |
| INV-M3 | Owner membership must exist before the group creation transaction commits | **Service** | Created atomically in the same transaction as the group INSERT. Cannot be expressed as a DB constraint. |
| INV-M4 | Exactly one `owner` must exist per group at all times | **Service** | Cross-row count logic. DB cannot enforce "exactly one of this value per group". Ownership transfer (V2) must maintain this invariant during the role swap. |
| INV-M5 | Owner cannot be removed from the group | **Service** | Business rule: "There is never a group with zero owners." Checked before `deleteMembership`. |
| INV-M6 | Owner cannot leave the group | **Service** | Same as INV-M5 — the owner IS the group's final authority. |
| INV-M7 | A member cannot promote their own role | **Service** | Privilege escalation guard. The requester's current role is checked against the target userId before any update. |
| INV-M8 | Only `owner` or `admin` may add members | **Service** | RBAC check. Enforced in service after middleware confirms identity. |
| INV-M9 | Only `owner` or `admin` may remove members | **Service** | RBAC check. |
| INV-M10 | Only `owner` or `admin` may update group metadata | **Service** | RBAC check. |
| INV-M11 | A member being removed must have zero outstanding balance in the group | **Future Module** | Balance Engine does not exist yet. Extension point is a clearly named stub call in `removeMember()`. |
| INV-M12 | The target user must exist in the `users` table before being added as a member | **Service** | `user.repository.findUserById(userId)` before `createMembership`. The FK on `memberships.user_id` is the DB-level safety net. |

---

## 3. Responsibilities

### Routes (`src/routes/group.routes.js`)
- Declare URL patterns and HTTP methods.
- Chain middleware in the correct order: `isAuthenticated` → `authorize(roles)` → `validate*` → controller.
- No business logic.

### Validators (`src/validators/group.validator.js`)
- Validate request body shape and field formats.
- Validate route parameter formats (e.g., `groupId` is a numeric string).
- Validate that `role` in body is one of the allowed string values.
- Return 400 with field-level errors on failure.
- Do NOT check business rules (e.g., whether the group exists, whether the user is already a member — that is the service's job).

### Controllers (`src/controllers/group.controller.js`)
- Extract validated inputs from `req.body`, `req.params`, `req.user`.
- Call the appropriate service method.
- Translate the result into an HTTP response.
- Forward errors to `next(err)` — no error handling logic in the controller.
- Never contain conditional business logic.

### Services (`src/services/group.service.js`)
- Enforce all business invariants (INV-M3 through INV-M12).
- Own transaction boundaries for multi-table writes.
- Throw typed AppError subclasses (`NotFoundError`, `ForbiddenError`, `ConflictError`).
- Identify extension points for future modules.
- Never know about `req`/`res`.

### Repositories
- `src/repositories/group.repository.js` — all SQL for the `groups` table.
- `src/repositories/membership.repository.js` — all SQL for the `memberships` table. **Extend the existing stub.**
- Accept a `client` parameter for transaction-scoped operations (so the service can pass a pg pool client through).
- Never contain business logic.
- Return domain data or `null`. Never throw HTTP errors.

### Authorization Middleware (`src/middleware/authorize.js`)
**Existing middleware is structurally correct but has one gap to address:**
- It resolves the user's role from `membershipService.getUserRoleInGroup()`.
- It should attach the resolved role to `req.userRole` (or similar) so the service layer can access it without a second DB roundtrip.
- It does NOT make business decisions — it only confirms that the user has *at minimum* one of the required roles to enter the route.
- Fine-grained decisions (e.g., "owner cannot remove themselves") stay in the service.

---

## 4. Repository Design

### `src/repositories/group.repository.js` _(NEW)_

#### `createGroup(client, { name, createdBy })`
- **Input:** `client` (pg pool client for transaction), `name` (string), `createdBy` (userId BIGINT)
- **SQL:** `INSERT INTO groups (name, created_by) VALUES ($1, $2) RETURNING id, name, created_by, created_at, updated_at`
- **Output:** `{ id, name, created_by, created_at, updated_at }`
- **Nullability:** Never null — throws on DB error.
- **Why client param:** Called inside the group+membership creation transaction.

#### `findGroupById(groupId)`
- **Input:** `groupId` (BIGINT)
- **SQL:** `SELECT id, name, created_by, created_at, updated_at FROM groups WHERE id = $1`
- **Output:** `{ id, name, created_by, created_at, updated_at }` or `null`
- **Nullability:** Returns `null` if group does not exist. Service converts to `NotFoundError`.

#### `findGroupsForUser(userId)`
- **Input:** `userId` (BIGINT)
- **SQL:** `SELECT g.id, g.name, g.created_by, g.created_at, m.role FROM groups g JOIN memberships m ON g.id = m.group_id WHERE m.user_id = $1 ORDER BY g.created_at DESC`
- **Output:** Array of `{ id, name, created_by, created_at, role }`. Empty array if no groups.
- **Nullability:** Never null — returns `[]` if user has no memberships.
- **Note:** Intentionally returns the user's role in each group. The dashboard needs both the group info and the viewer's role. One query, no N+1.

#### `updateGroup(groupId, { name })`
- **Input:** `groupId`, `name` (only updatable field in V1)
- **SQL:** `UPDATE groups SET name = $1, updated_at = now() WHERE id = $2 RETURNING id, name, created_by, updated_at`
- **Output:** Updated group row or `null` (if row vanished between existence check and update, extremely rare).
- **Nullability:** Service checks existence before calling — `null` from here is treated as a 500-class unexpected state.

---

### `src/repositories/membership.repository.js` _(EXTEND existing stub)_

#### `createMembership(client, { groupId, userId, role })`
- **Input:** `client`, `groupId`, `userId`, `role`
- **SQL:** `INSERT INTO memberships (group_id, user_id, role) VALUES ($1, $2, $3) RETURNING id, group_id, user_id, role, joined_at`
- **Output:** Full membership row.
- **Nullability:** Never null. pg `23505` (duplicate) is caught and re-thrown as `ConflictError`.

#### `findMembership(userId, groupId)`
- **Existing.** Extend to return full membership row, not just role.
- **SQL:** `SELECT id, group_id, user_id, role, joined_at FROM memberships WHERE user_id = $1 AND group_id = $2`
- **Output:** Full membership row or `null`.

#### `findMembersByGroup(groupId)`
- **Input:** `groupId`
- **SQL:** `SELECT m.id, m.user_id, m.role, m.joined_at, u.name, u.email FROM memberships m JOIN users u ON m.user_id = u.id WHERE m.group_id = $1 ORDER BY m.joined_at ASC`
- **Output:** Array of enriched member rows (joined with `users`). Never null — returns `[]`.
- **Note:** JOIN avoids an N+1 query pattern (fetching user details one-by-one for each membership row).

#### `updateMemberRole(groupId, userId, newRole)`
- **Input:** `groupId`, `userId`, `newRole`
- **SQL:** `UPDATE memberships SET role = $1 WHERE group_id = $2 AND user_id = $3 RETURNING id, group_id, user_id, role, joined_at`
- **Output:** Updated membership row or `null`.

#### `deleteMembership(groupId, userId)`
- **Input:** `groupId`, `userId`
- **SQL:** `DELETE FROM memberships WHERE group_id = $1 AND user_id = $2 RETURNING id`
- **Output:** Deleted row id or `null` (if already deleted — service treats as `NotFoundError`).

#### `getMemberCount(groupId)` _(for future use, already needed for group deletion guard)_
- **Input:** `groupId`
- **SQL:** `SELECT COUNT(*) FROM memberships WHERE group_id = $1`
- **Output:** `{ count: number }`

---

## 5. Service Design

### `src/services/group.service.js` _(NEW)_

#### `createGroup(requesterId, { name })`
- **Transaction required:** YES. INSERT into `groups` and INSERT into `memberships` must be atomic.
- **Business Rules:**
  - Acquires a pool client.
  - `BEGIN`
  - `createGroup(client, { name, createdBy: requesterId })`
  - `createMembership(client, { groupId, userId: requesterId, role: 'owner' })`
  - `COMMIT`
  - On any error: `ROLLBACK`
- **Errors thrown:** `ConflictError` if group name is duplicate (if we add UNIQUE — currently not a DB constraint, so no error from this path in V1). Standard 500 on DB failure.
- **Returns:** `{ group, membership }` or just the group with its membership data.

#### `getGroupsForUser(userId)`
- **Transaction:** No.
- **Business Rules:** None beyond authentication (handled by middleware). Returns all groups where the user is a member.
- **Errors thrown:** None expected.

#### `getGroupById(requesterId, groupId)`
- **Transaction:** No.
- **Business Rules:**
  1. Group must exist → `NotFoundError` if not.
  2. Requester must be a member → `ForbiddenError` if not. (IDOR prevention: even knowing the ID should not reveal the group's details to non-members.)
- **Errors thrown:** `NotFoundError` (404), `ForbiddenError` (403).

#### `updateGroup(requesterId, groupId, { name })`
- **Transaction:** No (single table update).
- **Business Rules:**
  1. Group must exist → `NotFoundError`.
  2. Requester must be `owner` or `admin` → checked via `req.userRole` (set by `authorize` middleware — no second DB roundtrip needed).
- **Errors thrown:** `NotFoundError`, `ForbiddenError`.

#### `addMember(requesterId, groupId, { userId, role })`
- **Transaction:** No (single INSERT).
- **Business Rules:**
  1. Group must exist → `NotFoundError`.
  2. Requester must be `owner` or `admin` (enforced by middleware — confirmed in service as secondary check).
  3. Target user (`userId`) must exist → `NotFoundError`.
  4. `role === 'owner'` → `NotImplementedError('Ownership transfer is not supported in Version 1.')`. The validator permits 'owner' as a valid enum — this is the policy enforcement layer.
  5. Target user must not already be a member → `ConflictError`.
- **Errors thrown:** `NotFoundError`, `ConflictError`, `NotImplementedError`.

#### `getMembers(requesterId, groupId)`
- **Transaction:** No.
- **Business Rules:** Requester must be a member of the group → `ForbiddenError` if not (IDOR prevention).
- **Errors thrown:** `ForbiddenError`.

#### `updateMemberRole(requesterId, groupId, targetUserId, { role })`
- **Transaction:** No (single UPDATE).
- **Business Rules:**
  1. Requester must be `owner` or `admin` (middleware).
  2. Target membership must exist → `NotFoundError`.
  3. Requester cannot update their own role → `ForbiddenError` (privilege escalation).
  4. `role === 'owner'` → `NotImplementedError('Ownership transfer is not supported in Version 1.')`. Same reasoning as `addMember` — valid shape, blocked policy.
  5. Cannot demote an `owner` to `admin` or `member` → `ForbiddenError`.
- **Errors thrown:** `NotFoundError`, `ForbiddenError`, `NotImplementedError`.

#### `removeMember(requesterId, groupId, targetUserId)`
- **Transaction:** No (single DELETE), but future extension will require a read-then-delete pattern.
- **Business Rules:**
  1. Requester must be `owner` or `admin` (middleware).
  2. Target membership must exist → `NotFoundError`.
  3. Target user is not the owner → `ForbiddenError` (INV-M5).
  4. **[FUTURE EXTENSION POINT — Balance Engine]:** Call `balanceService.assertZeroBalance(groupId, targetUserId)` here. In V1, this line is present as a commented stub: `// await balanceService.assertZeroBalance(groupId, targetUserId);` This is the exact line where the Balance Engine integrates — no service redesign needed when it is implemented.
  5. Delete the membership row.
- **Errors thrown:** `NotFoundError`, `ForbiddenError`. Future: `UnprocessableError` if balance is non-zero.

---

## 6. Request Flow

### `POST /groups` — Create Group

```
isAuthenticated → (no authorize — any authenticated user can create)
→ validateCreateGroup
→ group.controller.createGroup
→ group.service.createGroup(req.user.id, { name })
  → BEGIN
  → group.repository.createGroup(client, { name, createdBy })
  → membership.repository.createMembership(client, { groupId, userId, role: 'owner' })
  → COMMIT
→ 201 { group, membership }
```

### `GET /groups` — List Groups for Authenticated User

```
isAuthenticated
→ group.controller.getGroups
→ group.service.getGroupsForUser(req.user.id)
  → group.repository.findGroupsForUser(userId)
→ 200 { groups: [...] }
```

### `GET /groups/:groupId` — Get Single Group

```
isAuthenticated → authorize(['owner','admin','member'])
→ group.controller.getGroup
→ group.service.getGroupById(req.user.id, req.params.groupId)
  → group.repository.findGroupById(groupId) — null → 404
  → membership confirmed by authorize middleware
→ 200 { group }
```

### `PATCH /groups/:groupId` — Update Group

```
isAuthenticated → authorize(['owner','admin'])
→ validateUpdateGroup
→ group.controller.updateGroup
→ group.service.updateGroup(req.user.id, groupId, { name })
  → group.repository.findGroupById(groupId) — null → 404
  → group.repository.updateGroup(groupId, { name })
→ 200 { group }
```

### `GET /groups/:groupId/members` — List Members

```
isAuthenticated → authorize(['owner','admin','member'])
→ group.controller.getMembers
→ group.service.getMembers(req.user.id, groupId)
  → membership.repository.findMembersByGroup(groupId)
→ 200 { members: [...] }
```

### `POST /groups/:groupId/members` — Add Member

```
isAuthenticated → authorize(['owner','admin'])
→ validateAddMember
→ group.controller.addMember
→ group.service.addMember(req.user.id, groupId, { userId, role })
  → group.repository.findGroupById(groupId) — null → 404
  → user.repository.findUserById(userId) — null → 404
  → membership.repository.findMembership(userId, groupId) — exists → 409
  → guard: role !== 'owner' — else → 403
  → membership.repository.createMembership(null, { groupId, userId, role })
→ 201 { membership }
```

### `PATCH /groups/:groupId/members/:userId` — Update Member Role

```
isAuthenticated → authorize(['owner','admin'])
→ validateUpdateMemberRole
→ group.controller.updateMemberRole
→ group.service.updateMemberRole(req.user.id, groupId, targetUserId, { role })
  → guard: requesterId !== targetUserId — else → 403 (self-promotion)
  → membership.repository.findMembership(targetUserId, groupId) — null → 404
  → guard: targetMembership.role !== 'owner' — else → 403 (cannot demote owner)
  → guard: role !== 'owner' — else → 403 (cannot promote to owner in V1)
  → membership.repository.updateMemberRole(groupId, targetUserId, role)
→ 200 { membership }
```

### `DELETE /groups/:groupId/members/:userId` — Remove Member

```
isAuthenticated → authorize(['owner','admin'])
→ group.controller.removeMember
→ group.service.removeMember(req.user.id, groupId, targetUserId)
  → membership.repository.findMembership(targetUserId, groupId) — null → 404
  → guard: targetMembership.role !== 'owner' — else → 403
  → // [FUTURE] await balanceService.assertZeroBalance(groupId, targetUserId)
  → membership.repository.deleteMembership(groupId, targetUserId)
→ 200 { message: 'Member removed.' }
```

---

## 7. Transactions

### Endpoints requiring transactions

#### `POST /groups` — **MANDATORY TRANSACTION**
```
BEGIN
  INSERT INTO groups (name, created_by) → group row
  INSERT INTO memberships (group_id, user_id, role='owner') → membership row
COMMIT
--- on any error ---
ROLLBACK
```
**Why:** If the group INSERT succeeds but the membership INSERT fails, the group exists with zero owners — a permanent violation of INV-M4. These two writes are a single atomic unit.

### All other endpoints — No transaction required
Each remaining endpoint either performs a single SQL write (INSERT membership, UPDATE group, UPDATE membership role, DELETE membership) or only reads. Single-statement writes in PostgreSQL are auto-committed and atomic by definition.

**Future:** `DELETE /groups/:groupId/members/:userId` will require a transaction when the Balance Engine is added — the balance check and the delete must be atomic under a lock to prevent TOCTOU (time-of-check/time-of-use) race conditions.

---

## 8. Authorization Matrix

| Operation | Owner | Admin | Member | Unauthenticated |
|---|:---:|:---:|:---:|:---:|
| `POST /groups` | ✅ | ✅ | ✅ | ❌ 401 |
| `GET /groups` | ✅ | ✅ | ✅ | ❌ 401 |
| `GET /groups/:groupId` | ✅ | ✅ | ✅ | ❌ 401/403 |
| `PATCH /groups/:groupId` | ✅ | ✅ | ❌ 403 | ❌ 401 |
| `GET /groups/:groupId/members` | ✅ | ✅ | ✅ | ❌ 401/403 |
| `POST /groups/:groupId/members` | ✅ | ✅ | ❌ 403 | ❌ 401 |
| `PATCH /groups/:groupId/members/:userId` | ✅ | ✅ | ❌ 403 | ❌ 401 |
| `DELETE /groups/:groupId/members/:userId` | ✅ | ✅ | ❌ 403 | ❌ 401 |

**Additional fine-grained rules (service layer, not middleware):**

| Operation | Owner | Admin |
|---|---|---|
| Remove self | ❌ (INV-M6) | ✅ |
| Remove owner | ❌ | ❌ |
| Promote self | ❌ | ❌ |
| Promote to owner | ❌ | ❌ (V1) |

---

## 9. Validation Rules

### `POST /groups` — `validateCreateGroup`

| Field | Rule | Error |
|---|---|---|
| `name` | Required. String. `1–100` chars after trim. | 400 |

### `PATCH /groups/:groupId` — `validateUpdateGroup`

| Field | Rule | Error |
|---|---|---|
| `name` | Required. String. `1–100` chars after trim. | 400 |
| `groupId` (param) | Must be a positive integer string. | 400 |

### `POST /groups/:groupId/members` — `validateAddMember`

| Field | Rule | Error |
|---|---|---|
| `userId` | Required. Must be a positive integer. | 400 |
| `role` | Required. Must be one of `owner`, `admin`, `member`. | 400 |
| `groupId` (param) | Must be a positive integer string. | 400 |

> [!NOTE]
> The validator accepts `owner` as a syntactically valid enum value — it is a legal string in this domain.
> Whether assigning the `owner` role is *permitted* is a business policy decision enforced in the service.
> Version 1 blocks it with `NotImplementedError`. Version 2 can lift that restriction in the service alone,
> with zero changes to the validator.

### `PATCH /groups/:groupId/members/:userId` — `validateUpdateMemberRole`

| Field | Rule | Error |
|---|---|---|
| `role` | Required. Must be one of `owner`, `admin`, `member`. | 400 |
| `groupId` (param) | Must be a positive integer string. | 400 |
| `userId` (param) | Must be a positive integer string. | 400 |

---

## 10. Error Catalogue

### `POST /groups`

| Status | Message | Trigger |
|---|---|---|
| 400 | `Validation failed` | Missing or invalid name |
| 401 | `Unauthorized` | Not authenticated |
| 500 | `Internal Server Error` | Transaction failure |

### `GET /groups`

| Status | Message | Trigger |
|---|---|---|
| 401 | `Unauthorized` | Not authenticated |

### `GET /groups/:groupId`

| Status | Message | Trigger |
|---|---|---|
| 401 | `Unauthorized` | Not authenticated |
| 403 | `Forbidden: Not a member of this group` | User is not a member |
| 404 | `Group not found` | Group does not exist |

### `PATCH /groups/:groupId`

| Status | Message | Trigger |
|---|---|---|
| 400 | `Validation failed` | Invalid name |
| 401 | `Unauthorized` | Not authenticated |
| 403 | `Forbidden: Insufficient permissions` | User is a member, not owner/admin |
| 404 | `Group not found` | Group does not exist |

### `GET /groups/:groupId/members`

| Status | Message | Trigger |
|---|---|---|
| 401 | `Unauthorized` | Not authenticated |
| 403 | `Forbidden` | Not a member |
| 404 | `Group not found` | Group does not exist |

### `POST /groups/:groupId/members`

| Status | Message | Trigger |
|---|---|---|
| 400 | `Validation failed` | Invalid userId or role |
| 401 | `Unauthorized` | Not authenticated |
| 403 | `Forbidden: Insufficient permissions` | Requester is a plain member |
| 403 | `Cannot add a member with owner role` | role = 'owner' passed in body |
| 404 | `Group not found` | Group does not exist |
| 404 | `User not found` | Target userId does not exist |
| 409 | `User is already a member of this group` | UNIQUE constraint / findMembership returns row |
| 501 | `Ownership transfer is not supported in Version 1` | role = 'owner' passed in body |

### `PATCH /groups/:groupId/members/:userId`

| Status | Message | Trigger |
|---|---|---|
| 400 | `Validation failed` | Invalid role value |
| 401 | `Unauthorized` | Not authenticated |
| 403 | `Forbidden: Insufficient permissions` | Requester is a plain member |
| 403 | `Cannot update your own role` | requesterId === targetUserId |
| 403 | `Cannot demote the group owner` | targetMembership.role === 'owner' |
| 501 | `Ownership transfer is not supported in Version 1` | role === 'owner' in body |
| 404 | `Group not found` | Group does not exist |
| 404 | `Member not found` | Target user has no membership in group |

### `DELETE /groups/:groupId/members/:userId`

| Status | Message | Trigger |
|---|---|---|
| 401 | `Unauthorized` | Not authenticated |
| 403 | `Forbidden: Insufficient permissions` | Requester is a plain member |
| 403 | `The group owner cannot be removed` | targetMembership.role === 'owner' |
| 404 | `Member not found` | No membership row for target |
| 422 | `Cannot remove member with outstanding balance` | **(Future)** Balance > 0 |

---

## 11. Future Extension Points

### Balance Engine
- **`removeMember()`** in `group.service.js`: A clearly commented stub `// await balanceService.assertZeroBalance(groupId, targetUserId);` is placed before `deleteMembership`. When the Balance Engine is implemented, this stub is uncommented and `balanceService` is imported. No service redesign required.
- **`DELETE /groups/:groupId`** (not in V1): Will require asserting all member balances are zero before teardown. Same pattern.

### Ownership Transfer (V2)
- `PATCH /groups/:groupId/members/:userId` with `role: 'owner'` is currently a 403.
- When V2 implements transfer: the guard `role !== 'owner'` is replaced with a `transferOwnership(requesterId, groupId, targetUserId)` call that runs a transaction to update both rows atomically.
- The route, validator, controller, and middleware require no changes — only the service method changes.

### Expense Module
- Expenses will be scoped under `/groups/:groupId/expenses`.
- They will consume `group.repository.findGroupById()` and `membership.repository.findMembership()` for existence and membership validation.
- No changes to the group module needed.

### Notifications (V2)
- `addMember()` service call is the correct extension point for emitting a `member.added` event.
- `removeMember()` is the extension point for `member.removed`.
- The event emission stub can be added to the service as a post-write call. No transaction required for notifications.

---

## 12. Security Review

### IDOR (Insecure Direct Object Reference)
- `GET /groups/:groupId` — **protected.** The `authorize` middleware queries the `memberships` table for the requesting user before the controller runs. A user who guesses a `groupId` but has no membership receives `403`, not `404`. This is correct — leaking "group not found vs. forbidden" lets attackers enumerate group IDs.
- `GET /groups/:groupId/members` — same protection via `authorize`.
- `PATCH` and `DELETE` member routes — `authorize(['owner','admin'])` prevents a member from accessing these routes entirely.

### Privilege Escalation
- **Self-promotion blocked in service:** A member cannot call `PATCH /groups/:groupId/members/:userId` with their own `userId` and a higher role, because `authorize(['owner','admin'])` would have already rejected them (they are a member, not owner/admin). Double-checked in service: `requesterId === targetUserId → 403`.
- **`owner` role injection via POST body:** The validator rejects `role: 'owner'` in add-member and update-role requests. Defense in depth.

### Authorization Middleware Gap
The existing `authorize.js` imports `membershipService` which imports `membershipRepository`. The middleware performs a DB query. If the same group endpoint handler also queries membership, we do **two** roundtrips for the same data. **Mitigation:** After `authorize` resolves the role, attach it to `req.userRole`. Service methods accept the caller's role from `req.userRole` for authorization checks rather than re-querying.

### Input Validation
- `groupId` and `userId` route params must be validated as positive integers before being passed to repositories. A non-numeric `groupId` like `../config` would fail silently in the SQL (returning null) rather than being rejected at the edge.

### Transaction Safety (Race Conditions)
- `POST /groups` creation is atomic — group and owner membership in one transaction. (INV-M3 guaranteed.)
- `DELETE member` future race: If Balance Engine check and DELETE are not in the same transaction under a row lock, two concurrent removals could both pass the balance check. When Balance Engine is added, the delete transaction must acquire a `SELECT ... FOR UPDATE` lock on the membership row.

---

## 13. Performance Review

### Expected Queries Per Request

| Endpoint | Queries | Index Used |
|---|---|---|
| `POST /groups` | 2 (INSERT groups, INSERT memberships) | — |
| `GET /groups` | 1 (JOIN groups + memberships) | `idx_memberships_user_id` |
| `GET /groups/:groupId` | 2 (authorize lookup, findGroupById) | `uq_memberships_group_user` |
| `PATCH /groups/:groupId` | 3 (authorize, findGroupById, updateGroup) | `uq_memberships_group_user` |
| `GET /groups/:groupId/members` | 2 (authorize, findMembersByGroup) | `idx_memberships_group_id` |
| `POST /groups/:groupId/members` | 4 (authorize, findGroup, findUser, createMembership) | various |
| `PATCH .../members/:userId` | 3 (authorize, findMembership target, updateMemberRole) | `uq_memberships_group_user` |
| `DELETE .../members/:userId` | 3 (authorize, findMembership target, deleteMembership) | `uq_memberships_group_user` |

### Potential N+1 Problems
- **`findMembersByGroup`** — mitigated. Uses a single JOIN query to fetch member details (name, email) alongside membership data. Never fetch users one-by-one in a loop.
- **`findGroupsForUser`** — mitigated. Returns group + member's role in a single JOIN query. Dashboard does not need a second query.

### Double-Query on Authorize
Every group-scoped endpoint performs one `authorize` query (membership lookup) AND potentially another membership/group lookup in the service. **Mitigation:** Pass the resolved role through `req.userRole` to avoid the second lookup in the service layer where possible.

---

## 14. Self-Review

### Architectural Violations Found

1. **`authorize.js` imports `membershipService`** — the middleware depends on the service layer. This is a minor violation since it introduces a service into infrastructure middleware. However, since the service is just a pass-through to the repository here, an acceptable alternative is having `authorize.js` import `membershipRepository` directly (same pattern as Passport → repository). **Decision:** Keep the current design for V1. The middleware is simple and the coupling is minimal. Document it explicitly as an intentional exception.

2. **`group.service.js` receives `req.userRole` from the controller** — some business decisions in the service (e.g., "only owner can do X") rely on the role resolved by middleware and passed down. This is correct — the service shouldn't re-query the DB for the caller's role when the middleware already paid for it. The service trusts the controller to pass this correctly.

### Duplicated Responsibilities Found and Resolved

- **`role: 'owner'` blocked in both validator AND service.** This is intentional defense-in-depth, not duplication. The validator gives a 400 (bad input). The service gives a 403 (forbidden operation). Different semantics, different layers.

### Leaky Abstractions Found

- **`req.membershipRole` passing:** The controller must extract `req.membershipRole` from the middleware and pass it explicitly to service methods. If a developer forgets to pass it, the service may miss an authorization check. **Mitigation:** Service method signatures explicitly require `callerRole` as a parameter — its absence causes an early throw, making the omission immediately obvious rather than silently permitting unauthorized operations.

### Hidden Coupling Found

- **`authorize.js` and `group.service.js` both resolve membership for the same request.** Addressed by the `req.userRole` pattern above.
- **`createGroup` transaction uses a pg pool client passed through to repositories.** Repositories must accept an optional `client` parameter (defaulting to the shared `query` helper if absent). This is the established Node.js/pg transaction pattern and is not hidden coupling — it is explicit and intentional.

---

> [!IMPORTANT]
> **Plan approved — proceeding to implementation.**
> Confirmed decisions:
> 1. **`req.membershipRole`** set by `authorize` middleware; passed as `callerRole` into service methods.
> 2. **`role` validator accepts full enum including `owner`** — `owner` rejection is a service-layer policy enforced with `NotImplementedError` in V1.
> 3. **Balance Engine extension point stub** in `removeMember()` as a commented call to `balanceService.assertZeroBalance()`.
> 4. **`findGroupsForUser`** returns role via single JOIN query — no N+1.
