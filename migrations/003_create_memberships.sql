BEGIN;

-- Migration: 003_create_memberships.sql
-- Responsibility: Create the memberships junction table.
-- Connects users to groups and carries the RBAC role for each member.
-- Depends on: users, groups — FKs added in 008_add_foreign_keys.sql.
--
-- rollback:
--   DROP TABLE IF EXISTS memberships;

CREATE TABLE memberships (
    id          BIGSERIAL       PRIMARY KEY,
    group_id    BIGINT          NOT NULL,
    user_id     BIGINT          NOT NULL,
    -- Role is enforced via CHECK constraint. Using VARCHAR + CHECK instead of a
    -- PostgreSQL ENUM because ENUM types require a separate ALTER TYPE migration
    -- to add new values, whereas CHECK constraints on VARCHAR are simpler to evolve.
    role        VARCHAR(20)     NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
    joined_at   TIMESTAMPTZ     NOT NULL DEFAULT now(),

    -- Composite UNIQUE constraint prevents a user from having duplicate membership
    -- rows in the same group. PostgreSQL automatically creates a B-tree index
    -- to enforce this constraint, which also satisfies the authorization query:
    -- SELECT role FROM memberships WHERE group_id = $1 AND user_id = $2
    CONSTRAINT uq_memberships_group_user UNIQUE (group_id, user_id)
);

COMMIT;
