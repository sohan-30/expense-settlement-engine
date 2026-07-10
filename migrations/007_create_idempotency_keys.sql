BEGIN;

-- Migration: 007_create_idempotency_keys.sql
-- Responsibility: Create the idempotency_keys table — the deduplication store that
-- guarantees settlement POST requests execute exactly once, even under network retries.
-- The service layer inserts a row with status='processing' at the start of a settlement
-- transaction and updates it to 'completed' on success. On retry, the service detects
-- the existing key and returns the cached response without re-executing the transaction.
-- Depends on: users (user_id) — FK added in 008_add_foreign_keys.sql.
--
-- rollback:
--   DROP TABLE IF EXISTS idempotency_keys;

CREATE TABLE idempotency_keys (
    id              BIGSERIAL       PRIMARY KEY,
    -- The key is the raw UUID submitted by the client in the X-Idempotency-Key header.
    key             VARCHAR(255)    NOT NULL,
    user_id         BIGINT          NOT NULL,
    -- request_hash is a hash of the full request payload. If a client reuses an
    -- idempotency key with a DIFFERENT payload, the service returns 409 Conflict.
    request_hash    VARCHAR(64)     NOT NULL,
    status          VARCHAR(20)     NOT NULL CHECK (status IN ('processing', 'completed', 'failed')),
    -- response_body stores the full JSON of the original successful response so that
    -- retries can return an identical, byte-for-byte response without re-executing.
    response_body   JSONB           NULL,
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    -- expires_at drives the background cleanup job. Idempotency records are kept
    -- long enough to cover the retry window (typically 24 hours), then purged.
    expires_at      TIMESTAMPTZ     NOT NULL,

    CONSTRAINT uq_idempotency_keys_key UNIQUE (key)
);

COMMIT;
