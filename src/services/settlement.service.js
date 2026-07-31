/**
 * Settlement Service
 *
 * Orchestrates the complete settlement creation lifecycle:
 * idempotency, locking, balance computation, validation, and write.
 *
 * Transaction boundary (in order):
 *   BEGIN
 *   → SELECT idempotency (duplicate detection)
 *   → INSERT idempotency 'processing'
 *   → SELECT membership FOR UPDATE (deadlock-safe: ORDER BY user_id ASC)
 *   → computeBalances(groupId, { client })  ← locked snapshot, sequential
 *   → business validation (net balance rules)
 *   → ASSERT Σ(netBalance) = 0            ← second invariant checkpoint
 *   → INSERT settlement
 *   → UPDATE idempotency 'completed' + response_body  ← single atomic UPDATE
 *   COMMIT
 *
 * All validation that does NOT require the lock runs outside the transaction
 * (shape checks in the validator). All financial validation runs inside the
 * transaction, on the locked snapshot.
 *
 * No writes occur outside of a transaction. No reads happen without a lock
 * when they affect financial correctness.
 */
import crypto from 'node:crypto';
import { getClient } from '../config/database.js';
import * as idempotencyRepository from '../repositories/idempotency.repository.js';
import * as membershipRepository from '../repositories/membership.repository.js';
import * as settlementRepository from '../repositories/settlement.repository.js';
import * as balanceService from './balance.service.js';
import { ForbiddenError, ConflictError, UnprocessableError } from '../errors/AppError.js';
import { DEFAULT_PAGE_LIMIT } from '../constants/pagination.js';

// Idempotency key TTL: 24 hours
const IDEMPOTENCY_TTL_HOURS = 24;

/**
 * Build a canonical SHA-256 hash of the settlement request payload.
 * Keys are sorted before stringification to ensure determinism regardless
 * of insertion order in the client's JSON body.
 *
 * @param {{ groupId, toUserId, amountPaise }} payload
 * @returns {string} hex-encoded SHA-256 hash
 */
const buildRequestHash = ({ groupId, toUserId, amountPaise }) => {
  const canonical = JSON.stringify({ groupId, toUserId, amountPaise }, Object.keys({ groupId, toUserId, amountPaise }).sort());
  return crypto.createHash('sha256').update(canonical).digest('hex');
};

// ---------------------------------------------------------------------------
// Idempotency: handle all duplicate key cases before the settlement logic
// ---------------------------------------------------------------------------

/**
 * Inspect an existing idempotency record and return the appropriate action.
 *
 * State machine:
 *   'completed'  → return cached response (200 OK)
 *   'processing' → return 409 (concurrent duplicate, retry later)
 *   'failed'     → delete the row; caller will re-INSERT and retry
 *
 * @returns {{ action: 'replay'|'conflict'|'retry', responseBody?: object }}
 */
const handleExistingKey = async (client, existingKey, requestHash) => {
  if (existingKey.status === 'completed' || existingKey.status === 'processing') {
    if (existingKey.request_hash !== requestHash) {
      throw new ConflictError('Idempotency key reused with a different request payload.');
    }
  }

  if (existingKey.status === 'completed') {
    return { action: 'replay', responseBody: existingKey.response_body };
  }

  if (existingKey.status === 'processing') {
    throw new ConflictError('A request with this idempotency key is already being processed. Retry after the previous request completes.');
  }

  // status === 'failed': retryable
  // The underlying cause (e.g., insufficient debt) may have resolved.
  await idempotencyRepository.deleteIdempotencyKey(client, existingKey.key, existingKey.user_id);
  return { action: 'retry' };
};

// ---------------------------------------------------------------------------
// Balance validation against the locked snapshot
// ---------------------------------------------------------------------------

/**
 * Validate business rules for the settlement against the current locked balances.
 *
 * Rules:
 *   1. from_user must have a negative net balance (they owe money, net).
 *   2. amountPaise must not exceed |from_user.netBalance| (no overpayment).
 *   3. to_user must have a positive net balance (they are owed money, net).
 *
 * Why validate to_user.netBalance > 0:
 * Prevents settling "with" a user who has no outstanding financial claim.
 * Paying a net debtor is economically meaningless and potentially adversarial.
 *
 * @param {Array<{userId, netBalance}>} balances
 * @param {number} fromUserId
 * @param {number} toUserId
 * @param {number} amountPaise
 */
const validateSettlement = (balances, fromUserId, toUserId, amountPaise) => {
  const fromBalance = balances.find(b => b.userId === fromUserId);
  const toBalance   = balances.find(b => b.userId === toUserId);

  if (!fromBalance || fromBalance.netBalance >= 0) {
    throw new UnprocessableError('You do not have an outstanding debt in this group.');
  }

  if (amountPaise > Math.abs(fromBalance.netBalance)) {
    throw new UnprocessableError(
      `Settlement amount (${amountPaise} paise) exceeds your outstanding debt (${Math.abs(fromBalance.netBalance)} paise).`
    );
  }

  if (!toBalance || toBalance.netBalance <= 0) {
    throw new UnprocessableError('The recipient does not have an outstanding credit in this group.');
  }

  // Invariant checkpoint 2: immediately before the write.
  // Proof: Σ = 0 is invariant under all correct balance computations (INV-E8).
  // This fires only if there is a bug in computeBalances or validateSettlement itself.
  const sum = balances.reduce((acc, b) => acc + b.netBalance, 0);
  if (sum !== 0) {
    throw new Error(`Balance invariant violated before INSERT: sum is ${sum}, expected 0.`);
  }
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Create a settlement — the core settlement transaction.
 *
 * @param {number} requesterId - The authenticated user's ID (must equal fromUserId)
 * @param {number|string} groupId
 * @param {{ toUserId, amountPaise, idempotencyKey }} data
 * @returns {{ settlement: object, statusCode: 200|201 }}
 */
export const createSettlement = async (requesterId, groupId, { toUserId, amountPaise, idempotencyKey }) => {
  const fromUserId = Number(requesterId);
  const numericGroupId = Number(groupId);
  const numericToUserId = Number(toUserId);
  const numericAmount = Number(amountPaise);

  const requestHash = buildRequestHash({ groupId: numericGroupId, toUserId: numericToUserId, amountPaise: numericAmount });
  const expiresAt = new Date(Date.now() + IDEMPOTENCY_TTL_HOURS * 60 * 60 * 1000);

  const client = await getClient();

  try {
    await client.query('BEGIN');

    // [1] Idempotency check
    const existing = await idempotencyRepository.findIdempotencyKey(client, idempotencyKey, fromUserId);
    if (existing) {
      const { action, responseBody } = await handleExistingKey(client, existing, requestHash);
      if (action === 'replay') {
        await client.query('ROLLBACK'); // nothing to write
        return { settlement: responseBody, statusCode: 200 };
      }
      // action === 'retry': failed row was deleted, fall through to fresh INSERT
    }

    // [2] Insert idempotency key (status='processing')
    try {
      await idempotencyRepository.insertIdempotencyKey(client, {
        key: idempotencyKey,
        userId: fromUserId,
        requestHash,
        expiresAt,
      });
    } catch (err) {
      // 23505: concurrent duplicate (race condition between check and insert)
      if (err.code === '23505') {
        const concurrent = await idempotencyRepository.findIdempotencyKey(client, idempotencyKey, fromUserId);
        const { action, responseBody } = await handleExistingKey(client, concurrent, requestHash);
        if (action === 'replay') {
          await client.query('ROLLBACK');
          return { settlement: responseBody, statusCode: 200 };
        }
        // Concurrent 'processing' → throw (handleExistingKey already threw ConflictError)
      }
      throw err;
    }

    // [3] Lock membership rows (ORDER BY user_id ASC — deadlock prevention)
    const lockedRows = await membershipRepository.lockMembershipRows({
      client,
      groupId: numericGroupId,
      userIds: [fromUserId, numericToUserId],
    });

    // Validate both users are group members (lock returns 0 rows for non-members)
    const lockedIds = new Set(lockedRows.map(r => Number(r.user_id)));
    if (!lockedIds.has(fromUserId)) {
      throw new ForbiddenError('Forbidden: Not a member of this group.');
    }
    if (!lockedIds.has(numericToUserId)) {
      throw new ForbiddenError('The recipient is not a member of this group.');
    }

    // [4] Compute balances using the locked snapshot (sequential — same client)
    const balances = await balanceService.computeBalances(numericGroupId, { client });

    // [5] Validate business rules against the locked snapshot
    validateSettlement(balances, fromUserId, numericToUserId, numericAmount);

    // [6] Insert the immutable settlement record
    const settlement = await settlementRepository.insertSettlement(client, {
      groupId: numericGroupId,
      fromUser: fromUserId,
      toUser: numericToUserId,
      amountPaise: numericAmount,
      createdBy: fromUserId,
    });

    // [7] Build response payload
    const responseBody = {
      id:          Number(settlement.id),
      groupId:     Number(settlement.group_id),
      fromUserId:  Number(settlement.from_user),
      toUserId:    Number(settlement.to_user),
      amountPaise: Number(settlement.amount_paise),
      createdAt:   settlement.created_at,
    };

    // [8] Mark idempotency key completed — single atomic UPDATE (status + response_body)
    await idempotencyRepository.completeIdempotencyKey(client, idempotencyKey, fromUserId, responseBody);

    await client.query('COMMIT');

    return { settlement: responseBody, statusCode: 201 };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Paginated list of settlements for a group.
 * Read-only. No transaction. No locks.
 *
 * @returns {{ settlements: Array, total: number, page: number, limit: number }}
 */
export const listSettlements = async (groupId, { page = 1, limit = DEFAULT_PAGE_LIMIT } = {}) => {
  const safeLimit = Math.min(Number(limit), 100);
  const safePage = Math.max(Number(page), 1);
  const offset = (safePage - 1) * safeLimit;

  const [settlements, total] = await Promise.all([
    settlementRepository.findSettlementsByGroup(groupId, { limit: safeLimit, offset }),
    settlementRepository.countSettlementsByGroup(groupId),
  ]);

  return {
    settlements: settlements.map(s => ({
      id:          Number(s.id),
      groupId:     Number(s.group_id),
      fromUserId:  Number(s.from_user),
      fromName:    s.from_name,
      toUserId:    Number(s.to_user),
      toName:      s.to_name,
      amountPaise: Number(s.amount_paise),
      createdAt:   s.created_at,
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
};
