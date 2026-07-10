BEGIN;

-- Migration: 005_create_expense_splits.sql
-- Responsibility: Create the expense_splits table — the immutable per-member share
-- allocation computed and stored at the moment an expense is recorded.
-- Splits are never recomputed or updated. They are the historical facts from which
-- the balance engine derives net positions.
-- Depends on: expenses, users — FKs added in 008_add_foreign_keys.sql.
--
-- rollback:
--   DROP TABLE IF EXISTS expense_splits;

CREATE TABLE expense_splits (
    id              BIGSERIAL   PRIMARY KEY,
    expense_id      BIGINT      NOT NULL,
    user_id         BIGINT      NOT NULL,
    -- share_paise >= 0 (not strictly > 0) because in an EQUAL split across N members,
    -- penny-drop rounding may assign 0 paise to some members.
    -- INV-003: Σ(share_paise) = expenses.amount_paise is enforced ONLY in the service
    -- layer. SQL CHECK constraints cannot aggregate across rows — this is a fundamental
    -- limitation of the relational CHECK constraint model.
    share_paise     BIGINT      NOT NULL CHECK (share_paise >= 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Prevents a user from appearing twice in the same expense's split list.
    CONSTRAINT uq_expense_splits_expense_user UNIQUE (expense_id, user_id)

    -- NOTE: No updated_at column. ExpenseSplits are immutable.
);

COMMIT;
