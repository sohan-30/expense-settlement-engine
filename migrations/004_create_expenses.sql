BEGIN;

-- Migration: 004_create_expenses.sql
-- Responsibility: Create the expenses table — an immutable financial event record.
-- Once inserted, expense rows are never updated. Corrections are handled via
-- reversal entries at the application layer.
-- Depends on: users (paid_by), groups — FKs added in 008_add_foreign_keys.sql.
--
-- rollback:
--   DROP TABLE IF EXISTS expenses;

CREATE TABLE expenses (
    id          BIGSERIAL       PRIMARY KEY,
    group_id    BIGINT          NOT NULL,
    paid_by     BIGINT          NOT NULL,
    description VARCHAR(255)    NOT NULL,
    -- INV-002: Amount must be strictly positive. Enforced at DB level as a hard guard.
    -- Primary enforcement is in the service layer (before the transaction begins).
    amount_paise BIGINT         NOT NULL CHECK (amount_paise > 0),
    split_type  VARCHAR(20)     NOT NULL CHECK (split_type IN ('EQUAL', 'EXACT')),
    created_at  TIMESTAMPTZ     NOT NULL DEFAULT now()

    -- NOTE: No updated_at column. Expenses are immutable financial facts.
    -- Any correction requires a reversal entry — never an UPDATE.
);

COMMIT;
