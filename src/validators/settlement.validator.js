/**
 * Settlement Validator
 *
 * Phase 1 validation: shape and format only.
 * No DB access. No business logic. Fast-fail before any resources are acquired.
 *
 * What validates HERE (outside the transaction):
 *   - X-Idempotency-Key header present and UUID format
 *   - toUserId is a positive integer
 *   - amountPaise is a positive integer
 *   - toUserId !== requesterId (cannot settle with yourself)
 *   - Pagination bounds
 *
 * What validates in SettlementService (inside the transaction, under locks):
 *   - from_user.netBalance < 0
 *   - amountPaise <= |netBalance|
 *   - to_user.netBalance > 0
 *   - Both users are group members
 */
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '../constants/pagination.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validate the X-Idempotency-Key header.
 * Must be present and a valid UUID v4 string.
 */
export const validateIdempotencyKeyHeader = (req, res, next) => {
  const key = req.headers['x-idempotency-key'];

  if (!key) {
    return res.status(400).json({ error: 'X-Idempotency-Key header is required.' });
  }

  if (!UUID_REGEX.test(key)) {
    return res.status(400).json({ error: 'X-Idempotency-Key must be a valid UUID.' });
  }

  next();
};

/**
 * Validate the POST /settlements request body.
 */
export const validateCreateSettlement = (req, res, next) => {
  const { toUserId, amountPaise } = req.body;
  const errors = [];

  if (toUserId === undefined || toUserId === null) {
    errors.push('toUserId is required.');
  } else if (!Number.isInteger(toUserId) || toUserId <= 0) {
    errors.push('toUserId must be a positive integer.');
  }

  if (amountPaise === undefined || amountPaise === null) {
    errors.push('amountPaise is required.');
  } else if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    errors.push('amountPaise must be a positive integer (paise).');
  }

  if (errors.length > 0) {
    return res.status(400).json({ error: errors.join(' ') });
  }

  // Cannot settle with yourself — a shape-level check, not a business rule.
  if (Number(toUserId) === req.user.id) {
    return res.status(400).json({ error: 'Cannot record a settlement with yourself.' });
  }

  next();
};

/**
 * Validate pagination query parameters for GET /settlements.
 */
export const validateSettlementPagination = (req, res, next) => {
  let { page = 1, limit = DEFAULT_PAGE_LIMIT } = req.query;
  page  = parseInt(page, 10);
  limit = parseInt(limit, 10);

  if (isNaN(page) || page < 1) {
    return res.status(400).json({ error: 'page must be a positive integer.' });
  }

  if (isNaN(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) {
    return res.status(400).json({ error: `limit must be between 1 and ${MAX_PAGE_LIMIT}.` });
  }

  req.pagination = { page, limit };
  next();
};
