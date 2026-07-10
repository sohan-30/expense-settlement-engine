BEGIN;

-- Migration: 002_create_groups.sql
-- Responsibility: Create the groups table.
-- Depends on: users (created_by) — FK added in 008_add_foreign_keys.sql.
--
-- rollback:
--   DROP TABLE IF EXISTS groups;

CREATE TABLE groups (
    id          BIGSERIAL       PRIMARY KEY,
    name        VARCHAR(100)    NOT NULL CHECK (length(trim(name)) > 0),
    -- created_by holds the user_id of the owner who initialized the group.
    -- FK constraint is deferred to 008_add_foreign_keys.sql.
    created_by  BIGINT          NOT NULL,
    created_at  TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ     NOT NULL DEFAULT now()
);

COMMIT;
