BEGIN;

-- Migration: 006_create_settlements.sql
-- Responsibility: Create the settlements table — an immutable counter-balancing
-- ledger entry recording that money was physically transferred between two members.
-- Settlements reduce outstanding debt. They are never updated or deleted.
-- Depends on: groups, users (from_user, to_user, created_by) — FKs in 008.
--
-- rollback:
--   DROP TABLE IF EXISTS settlements;

CREATE TABLE settlements (
    id              BIGSERIAL   PRIMARY KEY,
    group_id        BIGINT      NOT NULL,
    from_user       BIGINT      NOT NULL,
    to_user         BIGINT      NOT NULL,
    -- INV-004: amount_paise must be strictly positive and <= the outstanding debt
    -- at the time of lock acquisition. The > 0 constraint is enforced at DB level.
    -- The <= debt invariant is enforced in the service layer under a row-level lock.
    amount_paise    BIGINT      NOT NULL CHECK (amount_paise > 0),
    -- created_by records which user initiated the settlement (always from_user in V1).
    created_by      BIGINT      NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()

    -- NOTE: No updated_at column. Settlements are immutable financial events.
);

COMMIT;
