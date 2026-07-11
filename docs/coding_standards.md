# Coding Standards

These standards apply to every module in the Expense Settlement Engine.

Violating them requires an explicit architectural discussion.

No implementation begins until an implementation plan has been reviewed and approved.

---

# 1. Architecture

Every request follows exactly this flow.

Route
↓

Validator
↓

Controller
↓

Service
↓

Repository
↓

Database

No layer may bypass another.

---

# 2. Responsibilities

## Routes

- Define endpoints.
- Attach middleware.
- Call controllers.
- No business logic.

## Validators

- Validate request format.
- Validate input types.
- No database queries.

## Controllers

- Receive HTTP requests.
- Call services.
- Translate service results into HTTP responses.
- Never execute SQL.
- Never contain business logic.

## Services

- Contain business rules.
- Enforce invariants.
- Manage transactions.
- Coordinate repositories.
- Throw domain errors.

## Repositories

- The ONLY layer allowed to communicate with PostgreSQL.
- No business logic.
- No HTTP logic.
- Return domain data only.

---

# 3. Database

- Money is always stored as integer paise.
- Never use float or decimal for currency.
- Never compute balances inside SQL.
- ExpenseSplit is immutable.
- Settlements are immutable.
- Store facts.
- Compute views.

**Schema Philosophy:**
No column is added unless a concrete query or business invariant demands it.
Every column introduces maintenance cost.

---

# 4. Transactions

Every multi-table write must execute inside a PostgreSQL transaction.

Always

BEGIN

↓

Business Logic

↓

COMMIT

or

ROLLBACK

Never leave partial writes.

---

# 5. Concurrency

Financial operations must lock membership rows.

Always lock memberships in ascending user_id order.

Never change the lock acquisition order.

---

# 6. Error Handling

Services throw errors.

Controllers convert them into HTTP responses.

Repositories never return HTTP responses.

---

# 7. Naming

Files

feature.layer.js

Examples

expense.service.js

group.repository.js

auth.controller.js

Variables

camelCase

Classes

PascalCase

Constants

UPPER_CASE

---

# 8. SQL

Parameterized queries only.

Never concatenate SQL strings.

Always use placeholders.

SELECT ...

WHERE id = $1

---

# 9. Security

Passwords

bcrypt

12 rounds

Sessions

Passport

Never expose password hashes.

Never trust client input.

Always validate.

---

# 10. Logging

Log meaningful events.

Never log passwords.

Never log session secrets.

---

# 11. Comments

Explain WHY.

Not WHAT.

Bad

// increment i

Good

// Lock membership rows to prevent concurrent settlements

---

# 12. Testing

Business logic should be testable without Express.

Services should not depend on req/res.

---

# 13. General Principles

Keep functions small.

Prefer composition over duplication.

Avoid premature optimization.

Prefer readability over cleverness.

Write code for the next engineer.

Assume that engineer is yourself in six months.

---

# 14. Migration Principles

- Each migration has exactly one responsibility.
- Migrations are immutable once committed.
- Schema migrations never contain seed data.
- Every migration has a corresponding rollback.
- Foreign keys are introduced only after all tables exist.
- Indexes are created after constraints.
- Migration filenames are ordered chronologically.
- Every migration is wrapped in `BEGIN;` ... `COMMIT;`. Migrations are atomic by default.
- Never execute migration SQL manually. Always use the migration framework.
- Migrations must fail loudly. Do not use `IF NOT EXISTS` to suppress errors that indicate unexpected schema state.

# 15. Balance Engine Rule

- SQL aggregates. JavaScript optimizes.