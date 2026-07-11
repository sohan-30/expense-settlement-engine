/**
 * Expense Validator
 *
 * Validates request shape and field formats only.
 * Business rules (membership, sum equality) stay in the service.
 *
 * Key distinction:
 *   400 — malformed request (wrong type, missing field, invalid format)
 *   422 — well-formed request that violates a financial invariant (service layer)
 */

import { SPLIT_TYPES } from '../constants/splitTypes.js';

const VALID_SPLIT_TYPES = Object.values(SPLIT_TYPES);
const isPositiveInt = (v) => Number.isInteger(v) && v > 0;
const isNonNegativeInt = (v) => Number.isInteger(v) && v >= 0;

export const validateCreateExpense = (req, res, next) => {
  const errors = [];
  const { description, amountPaise, splitType, paidBy, participants } = req.body;

  // description
  if (!description || typeof description !== 'string' || description.trim().length === 0) {
    errors.push({ field: 'description', message: 'description is required.' });
  } else if (description.trim().length > 255) {
    errors.push({ field: 'description', message: 'description must not exceed 255 characters.' });
  }

  // amountPaise — must be a positive integer (no floats — bcrypt-style silent error prevention)
  if (amountPaise === undefined || amountPaise === null) {
    errors.push({ field: 'amountPaise', message: 'amountPaise is required.' });
  } else if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    errors.push({ field: 'amountPaise', message: 'amountPaise must be a positive integer (paise, no decimals).' });
  }

  // splitType
  if (!splitType || !VALID_SPLIT_TYPES.includes(splitType)) {
    errors.push({ field: 'splitType', message: `splitType must be one of: ${VALID_SPLIT_TYPES.join(', ')}.` });
  }

  // paidBy
  if (!isPositiveInt(paidBy)) {
    errors.push({ field: 'paidBy', message: 'paidBy must be a positive integer userId.' });
  }

  // participants
  if (!Array.isArray(participants) || participants.length === 0) {
    errors.push({ field: 'participants', message: 'participants must be a non-empty array.' });
  } else {
    participants.forEach((p, i) => {
      if (!isPositiveInt(p?.userId)) {
        errors.push({ field: `participants[${i}].userId`, message: 'userId must be a positive integer.' });
      }
      // sharePaise required only for EXACT — for EQUAL the algorithm computes it
      if (splitType === SPLIT_TYPES.EXACT && !isNonNegativeInt(p?.sharePaise)) {
        errors.push({ field: `participants[${i}].sharePaise`, message: 'sharePaise must be a non-negative integer for EXACT splits.' });
      }
    });
  }

  if (errors.length > 0) return res.status(400).json({ error: 'Validation failed.', errors });
  next();
};

export const validatePagination = (req, res, next) => {
  const errors = [];
  const { page, limit } = req.query;

  if (page !== undefined) {
    const p = Number(page);
    if (!Number.isInteger(p) || p < 1) {
      errors.push({ field: 'page', message: 'page must be a positive integer.' });
    }
  }

  if (limit !== undefined) {
    const l = Number(limit);
    if (!Number.isInteger(l) || l < 1 || l > 100) {
      errors.push({ field: 'limit', message: 'limit must be an integer between 1 and 100.' });
    }
  }

  if (errors.length > 0) return res.status(400).json({ error: 'Validation failed.', errors });
  next();
};

export const validateExpenseParams = (req, res, next) => {
  const errors = [];
  const { groupId, expenseId } = req.params;

  if (!/^\d+$/.test(groupId) || Number(groupId) <= 0) {
    errors.push({ field: 'groupId', message: 'groupId must be a positive integer.' });
  }
  if (!/^\d+$/.test(expenseId) || Number(expenseId) <= 0) {
    errors.push({ field: 'expenseId', message: 'expenseId must be a positive integer.' });
  }

  if (errors.length > 0) return res.status(400).json({ error: 'Validation failed.', errors });
  next();
};
