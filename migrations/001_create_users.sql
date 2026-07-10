BEGIN;

-- Migration: 001_create_users.sql
-- Responsibility: Create the users table — the root entity of the entire schema.
-- All other entities reference users. This migration has zero foreign key dependencies.
--
-- rollback:
--   DROP TABLE IF EXISTS users;

CREATE TABLE users (
    id          BIGSERIAL       PRIMARY KEY,
    name        VARCHAR(100)    NOT NULL CHECK (length(trim(name)) > 0),
    -- email is normalized to lowercase in the service layer before storage.
    email       VARCHAR(255)    NOT NULL UNIQUE,
    -- password_hash is NULL for OAuth-only users who have never set a local password
    password_hash VARCHAR(255)  NULL,
    created_at  TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ     NOT NULL DEFAULT now()
);

COMMIT;
