/**
 * Group Validator
 *
 * Validates request shape and field formats only.
 * Business policy (e.g., whether 'owner' role is permitted) stays in the service.
 */
import { ROLES } from '../constants/roles.js';

const VALID_ROLES = Object.values(ROLES); // ['owner', 'admin', 'member']

const isPositiveIntegerString = (value) => /^\d+$/.test(String(value)) && Number(value) > 0;

export const validateCreateGroup = (req, res, next) => {
  const errors = [];
  const { name } = req.body;

  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    errors.push({ field: 'name', message: 'Group name is required.' });
  } else if (name.trim().length > 100) {
    errors.push({ field: 'name', message: 'Group name must not exceed 100 characters.' });
  }

  if (errors.length > 0) return res.status(400).json({ error: 'Validation failed.', errors });
  next();
};

export const validateUpdateGroup = (req, res, next) => {
  const errors = [];
  const { name } = req.body;
  const { groupId } = req.params;

  if (!isPositiveIntegerString(groupId)) {
    errors.push({ field: 'groupId', message: 'groupId must be a positive integer.' });
  }

  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    errors.push({ field: 'name', message: 'Group name is required.' });
  } else if (name.trim().length > 100) {
    errors.push({ field: 'name', message: 'Group name must not exceed 100 characters.' });
  }

  if (errors.length > 0) return res.status(400).json({ error: 'Validation failed.', errors });
  next();
};

export const validateAddMember = (req, res, next) => {
  const errors = [];
  const { userId, role } = req.body;
  const { groupId } = req.params;

  if (!isPositiveIntegerString(groupId)) {
    errors.push({ field: 'groupId', message: 'groupId must be a positive integer.' });
  }

  if (!userId || !isPositiveIntegerString(userId)) {
    errors.push({ field: 'userId', message: 'userId must be a positive integer.' });
  }

  if (!role || !VALID_ROLES.includes(role)) {
    errors.push({ field: 'role', message: `role must be one of: ${VALID_ROLES.join(', ')}.` });
  }

  if (errors.length > 0) return res.status(400).json({ error: 'Validation failed.', errors });
  next();
};

export const validateUpdateMemberRole = (req, res, next) => {
  const errors = [];
  const { role } = req.body;
  const { groupId, userId } = req.params;

  if (!isPositiveIntegerString(groupId)) {
    errors.push({ field: 'groupId', message: 'groupId must be a positive integer.' });
  }

  if (!isPositiveIntegerString(userId)) {
    errors.push({ field: 'userId', message: 'userId must be a positive integer.' });
  }

  if (!role || !VALID_ROLES.includes(role)) {
    errors.push({ field: 'role', message: `role must be one of: ${VALID_ROLES.join(', ')}.` });
  }

  if (errors.length > 0) return res.status(400).json({ error: 'Validation failed.', errors });
  next();
};

export const validateGroupIdParam = (req, res, next) => {
  if (!isPositiveIntegerString(req.params.groupId)) {
    return res.status(400).json({ error: 'Validation failed.', errors: [{ field: 'groupId', message: 'groupId must be a positive integer.' }] });
  }
  next();
};

export const validateMemberParams = (req, res, next) => {
  const errors = [];
  if (!isPositiveIntegerString(req.params.groupId)) {
    errors.push({ field: 'groupId', message: 'groupId must be a positive integer.' });
  }
  if (!isPositiveIntegerString(req.params.userId)) {
    errors.push({ field: 'userId', message: 'userId must be a positive integer.' });
  }
  if (errors.length > 0) return res.status(400).json({ error: 'Validation failed.', errors });
  next();
};
