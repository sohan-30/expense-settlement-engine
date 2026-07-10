BEGIN;

-- Migration: 008_add_foreign_keys.sql
-- Responsibility: Introduce ALL referential integrity constraints across the schema.
-- This is the single authoritative document for every cross-table relationship.
-- All tables are guaranteed to exist before this migration runs (001–007 precede it).
--
-- Why deferred from CREATE TABLE:
--   - Separation of concerns: structure vs. relationships.
--   - Single file for PR review of the entire relational model.
--   - Enables parallel development of table definitions.
--   - Cleaner, dependency-free rollback (DROP FK before DROP TABLE).
--
-- rollback:
--   ALTER TABLE groups           DROP CONSTRAINT fk_groups_created_by;
--   ALTER TABLE memberships      DROP CONSTRAINT fk_memberships_group_id;
--   ALTER TABLE memberships      DROP CONSTRAINT fk_memberships_user_id;
--   ALTER TABLE expenses         DROP CONSTRAINT fk_expenses_group_id;
--   ALTER TABLE expenses         DROP CONSTRAINT fk_expenses_paid_by;
--   ALTER TABLE expense_splits   DROP CONSTRAINT fk_expense_splits_expense_id;
--   ALTER TABLE expense_splits   DROP CONSTRAINT fk_expense_splits_user_id;
--   ALTER TABLE settlements      DROP CONSTRAINT fk_settlements_group_id;
--   ALTER TABLE settlements      DROP CONSTRAINT fk_settlements_from_user;
--   ALTER TABLE settlements      DROP CONSTRAINT fk_settlements_to_user;
--   ALTER TABLE settlements      DROP CONSTRAINT fk_settlements_created_by;
--   ALTER TABLE idempotency_keys DROP CONSTRAINT fk_idempotency_keys_user_id;

-- groups
ALTER TABLE groups
    ADD CONSTRAINT fk_groups_created_by
    FOREIGN KEY (created_by) REFERENCES users (id);

-- memberships
ALTER TABLE memberships
    ADD CONSTRAINT fk_memberships_group_id
    FOREIGN KEY (group_id) REFERENCES groups (id) ON DELETE CASCADE;

ALTER TABLE memberships
    ADD CONSTRAINT fk_memberships_user_id
    FOREIGN KEY (user_id) REFERENCES users (id);

-- expenses
ALTER TABLE expenses
    ADD CONSTRAINT fk_expenses_group_id
    FOREIGN KEY (group_id) REFERENCES groups (id);

ALTER TABLE expenses
    ADD CONSTRAINT fk_expenses_paid_by
    FOREIGN KEY (paid_by) REFERENCES users (id);

-- expense_splits
-- ON DELETE CASCADE: if an expense is hard-deleted (Version 1 delete strategy),
-- its splits must be atomically removed to avoid orphaned records.
ALTER TABLE expense_splits
    ADD CONSTRAINT fk_expense_splits_expense_id
    FOREIGN KEY (expense_id) REFERENCES expenses (id) ON DELETE CASCADE;

ALTER TABLE expense_splits
    ADD CONSTRAINT fk_expense_splits_user_id
    FOREIGN KEY (user_id) REFERENCES users (id);

-- settlements
ALTER TABLE settlements
    ADD CONSTRAINT fk_settlements_group_id
    FOREIGN KEY (group_id) REFERENCES groups (id);

ALTER TABLE settlements
    ADD CONSTRAINT fk_settlements_from_user
    FOREIGN KEY (from_user) REFERENCES users (id);

ALTER TABLE settlements
    ADD CONSTRAINT fk_settlements_to_user
    FOREIGN KEY (to_user) REFERENCES users (id);

ALTER TABLE settlements
    ADD CONSTRAINT fk_settlements_created_by
    FOREIGN KEY (created_by) REFERENCES users (id);

-- idempotency_keys
ALTER TABLE idempotency_keys
    ADD CONSTRAINT fk_idempotency_keys_user_id
    FOREIGN KEY (user_id) REFERENCES users (id);

COMMIT;
