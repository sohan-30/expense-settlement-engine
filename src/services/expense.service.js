/**
 * Expense Service
 *
 * Enforces all financial business invariants for the Expense Ledger.
 * Completely independent of Express, HTTP, and Passport.
 *
 * Architecture note — computation before transaction:
 * All validation and split computation happens BEFORE BEGIN. The transaction
 * is a pure write sequence with no reads inside it. This minimizes lock hold
 * time and avoids opening a transaction for requests that will fail anyway.
 */
import { getClient } from '../config/database.js';
import * as expenseRepository from '../repositories/expense.repository.js';
import * as groupRepository from '../repositories/group.repository.js';
import * as membershipRepository from '../repositories/membership.repository.js';
import { computeEqualSplits, computeExactSplits } from '../algorithms/splitCalculator.js';
import { ROLES } from '../constants/roles.js';
import { SPLIT_TYPES } from '../constants/splitTypes.js';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '../constants/pagination.js';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  UnprocessableError,
} from '../errors/AppError.js';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Compute splits for the given strategy.
 * Returns the split array. Does NOT open a transaction.
 * Throws Error (not an AppError) if the invariant is violated — this indicates
 * a bug in the calculator, not a user error.
 */
const computeSplits = (splitType, amountPaise, participants) => {
  let splits;

  if (splitType === SPLIT_TYPES.EQUAL) {
    splits = computeEqualSplits(amountPaise, participants);
  } else {
    // EXACT — service has already verified the sum before calling this.
    splits = computeExactSplits(participants);
  }

  // Defensive invariant assertion — runs for both strategies.
  // If this fires, it is a calculator bug, not a user error.
  const computedSum = splits.reduce((acc, s) => acc + s.sharePaise, 0);
  if (computedSum !== amountPaise) {
    throw new Error(
      `Split invariant violated: computed ${computedSum}, expected ${amountPaise}. This is a calculator bug.`
    );
  }

  return splits;
};

// ---------------------------------------------------------------------------
// Service methods
// ---------------------------------------------------------------------------

/**
 * Create an expense with its splits atomically.
 *
 * Pre-transaction sequence (fast-fail before any SQL write):
 *   1. Group existence
 *   2. Load all member IDs — one query, O(1) lookups thereafter
 *   3. paidBy membership
 *   4. Duplicate participant detection (Set size check, no DB call)
 *   5. All participant memberships
 *   6. EXACT: sum pre-verification
 *   7. Compute splits
 *   8. Defensive sum assertion
 *
 * Transaction (pure writes, no reads):
 *   BEGIN → INSERT expense → INSERT splits (batch) → COMMIT
 *
 * Note on paidBy in participants:
 * paidBy does NOT need to appear in participants. Payment and consumption are
 * orthogonal concepts. The Balance Engine (Milestone 5) derives the payer's
 * net credit from expense.paid_by — not from their split share.
 */
export const createExpense = async (groupId, { paidBy, description, amountPaise, splitType, participants }) => {
  // 1. Group must exist
  const group = await groupRepository.findGroupById(groupId);
  if (!group) throw new NotFoundError('Group not found.');

  // 2. Load all member IDs once — O(1) lookups below
  const memberIds = await membershipRepository.findMemberIdsByGroup(groupId);

  // 3. paidBy must be a group member
  if (!memberIds.has(Number(paidBy))) {
    throw new ForbiddenError('paidBy user is not a member of this group.');
  }

  // 4. Detect duplicate participants pre-transaction (no DB call needed)
  const participantIds = participants.map(p => Number(p.userId));
  const uniqueIds = new Set(participantIds);
  if (uniqueIds.size !== participantIds.length) {
    throw new ConflictError('Participant appears more than once.');
  }

  // 5. All participants must be group members
  for (const userId of participantIds) {
    if (!memberIds.has(userId)) {
      throw new ForbiddenError(`Participant ${userId} is not a member of this group.`);
    }
  }

  // 6. EXACT: verify sum before opening a transaction
  if (splitType === SPLIT_TYPES.EXACT) {
    const clientSum = participants.reduce((sum, p) => sum + p.sharePaise, 0);
    if (clientSum !== amountPaise) {
      throw new UnprocessableError(
        `Split amounts must sum to the total expense amount. Expected ${amountPaise}, got ${clientSum}.`
      );
    }
  }

  // 7 & 8. Compute splits and verify invariant — all before BEGIN
  const splits = computeSplits(splitType, amountPaise, participants);

  // Transaction: pure writes only
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const expense = await expenseRepository.createExpense(client, {
      groupId,
      paidBy,
      description: description.trim(),
      amountPaise,
      splitType,
    });

    const splitRows = await expenseRepository.createExpenseSplitsBatch(
      client,
      splits.map(s => ({ expenseId: expense.id, userId: s.userId, sharePaise: s.sharePaise }))
    );

    await client.query('COMMIT');
    return { expense, splits: splitRows };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * List expenses for a group with pagination.
 * authorize middleware confirms group membership before this runs.
 *
 * Uses Promise.all to run data query and count query in parallel.
 */
export const listExpenses = async (groupId, { page = 1, limit = DEFAULT_PAGE_LIMIT }) => {
  const safeLimit = Math.min(Number(limit), MAX_PAGE_LIMIT);
  const safePage = Math.max(Number(page), 1);
  const offset = (safePage - 1) * safeLimit;

  const [expenses, total] = await Promise.all([
    expenseRepository.findExpensesByGroup(groupId, { limit: safeLimit, offset }),
    expenseRepository.countExpensesByGroup(groupId),
  ]);

  return {
    expenses,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
};

/**
 * Get a single expense.
 * findExpenseByIdAndGroup scopes the lookup to group_id — IDOR prevention.
 */
export const getExpense = async (groupId, expenseId) => {
  const expense = await expenseRepository.findExpenseByIdAndGroup(expenseId, groupId);
  if (!expense) throw new NotFoundError('Expense not found.');
  return expense;
};

/**
 * Get splits for an expense.
 * Verifies the expense exists first — findSplitsByExpense would silently return []
 * for a non-existent expense, indistinguishable from "no splits" (an impossible state).
 */
export const getExpenseSplits = async (groupId, expenseId) => {
  const expense = await expenseRepository.findExpenseByIdAndGroup(expenseId, groupId);
  if (!expense) throw new NotFoundError('Expense not found.');
  return expenseRepository.findSplitsByExpense(expenseId);
};

/**
 * Batch-fetch splits for a list of expense IDs.
 * Returns a Map<expenseId, splits[]> — used by the page-service to attach
 * split data to the expense list without N+1 queries.
 */
export const getSplitsForExpenses = async (expenseIds) => {
  return expenseRepository.findSplitsByExpenseIds(expenseIds);
};

/**
 * Delete an expense and cascade-remove its splits.
 *
 * Authorization rules (service-enforced, middleware only does coarse gate):
 *   - owner/admin: can delete any expense in the group.
 *   - member:      can only delete expenses where expense.paid_by === requesterId.
 *
 * Why this lives in the service and not middleware:
 * The rule depends on expense.paid_by, which requires reading the expense first.
 * Middleware has no business context — it cannot make this decision without
 * violating the separation of concerns we've maintained throughout this project.
 *
 * [FUTURE EXTENSION — Balance Engine]:
 * When implemented, uncomment the following before the delete:
 *   await balanceService.assertZeroNetFromExpense(expenseId);
 * No service redesign required — this is the exact insertion point.
 */
export const deleteExpense = async (requesterId, callerRole, groupId, expenseId) => {
  const expense = await expenseRepository.findExpenseByIdAndGroup(expenseId, groupId);
  if (!expense) throw new NotFoundError('Expense not found.');

  if (callerRole === ROLES.MEMBER && Number(expense.paid_by) !== Number(requesterId)) {
    throw new ForbiddenError('You can only delete expenses you paid for.');
  }

  // Settlement-aware guard: protect ledger consistency.
  //
  // Once any settlement has been recorded in this group that involves a
  // participant of this expense (payer or split-member), deleting the expense
  // would corrupt the balance history — balances, suggestions, and history
  // would all become inconsistent with the recorded payments.
  //
  // Rule: expense can only be deleted if no settlement in this group
  // references any participant affected by this expense.
  const settlementLocked = await expenseRepository.hasSettlementsForExpense(expenseId, groupId);
  if (settlementLocked) {
    throw new ConflictError(
      'This expense cannot be deleted because settlements have already been recorded in this group involving its participants. ' +
      'Deleting it would corrupt the balance history.'
    );
  }

  await expenseRepository.deleteExpense(expenseId, groupId);
  return { message: 'Expense deleted.' };
};
