/**
 * Idempotency Repository
 *
 * All SQL for the idempotency_keys table.
 * Every method requires a pg client — idempotency operations always run
 * inside the same transaction as the settlement they protect.
 *
 * Why always inside the transaction:
 * If the idempotency INSERT were committed in a prior separate transaction,
 * a server crash before the settlement commits would leave a 'processing'
 * ghost key. Every retry would see 'processing' and return 409 permanently.
 * Inside the same transaction: crash → auto-ROLLBACK → both rows disappear
 * → retry proceeds as a fresh first request. Crash safety is automatic.
 *
 * Idempotency lookup is scoped to (key, user_id) — not just key.
 * Two different users cannot share a cached response via key collision.
 */
import { ConflictError } from '../errors/AppError.js';

/**
 * Find an existing idempotency key scoped to the requesting user.
 *
 * @param {object} client - pg transaction client (required)
 * @param {string} key - The X-Idempotency-Key header value
 * @param {number} userId - The authenticated user's ID
 * @returns {{ id, key, user_id, request_hash, status, response_body } | null}
 */
export const findIdempotencyKey = async (client, key, userId) => {
  const { rows } = await client.query(
    `SELECT id, key, user_id, request_hash, status, response_body
     FROM idempotency_keys
     WHERE key = $1 AND user_id = $2`,
    [key, userId]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Insert a new idempotency key with status='processing'.
 * Called at the start of every settlement transaction.
 *
 * On 23505 (concurrent duplicate): the caller MUST handle this by
 * fetching the existing row and branching by status:
 *   'completed'  → return cached response (200)
 *   'processing' → return 409 Conflict
 *   'failed'     → delete row and re-INSERT (retry)
 *
 * @param {object} client - pg transaction client (required)
 * @param {{ key, userId, requestHash, expiresAt }} data
 * @returns {{ id, key, status }}
 */
export const insertIdempotencyKey = async (client, { key, userId, requestHash, expiresAt }) => {
  const { rows } = await client.query(
    `INSERT INTO idempotency_keys (key, user_id, request_hash, status, expires_at)
     VALUES ($1, $2, $3, 'processing', $4)
     RETURNING id, key, status`,
    [key, userId, requestHash, expiresAt]
  );
  return rows[0];
};

/**
 * Atomically mark a key as completed and store the response body.
 *
 * Why single UPDATE for both status and response_body:
 * A two-step approach (store body, then mark completed) is not needed —
 * both columns are set atomically in one SQL statement. A 'completed' row
 * with response_body=NULL can never exist. This eliminates any window where
 * a concurrent retry could read 'completed' but find no cached response.
 *
 * @param {object} client - pg transaction client (required)
 * @param {string} key
 * @param {object} responseBody - The full JSON response to cache
 */
export const completeIdempotencyKey = async (client, key, userId, responseBody) => {
  await client.query(
    `UPDATE idempotency_keys
     SET status = 'completed', response_body = $3
     WHERE key = $1 AND user_id = $2`,
    [key, userId, responseBody]
  );
};

/**
 * Delete a failed idempotency key to allow retry.
 * 'failed' keys are retryable — the underlying cause (e.g., insufficient debt)
 * may have resolved since the failure. The client should be allowed to retry.
 *
 * @param {object} client - pg transaction client (required)
 * @param {string} key
 */
export const deleteIdempotencyKey = async (client, key, userId) => {
  await client.query(
    'DELETE FROM idempotency_keys WHERE key = $1 AND user_id = $2',
    [key, userId]
  );
};
