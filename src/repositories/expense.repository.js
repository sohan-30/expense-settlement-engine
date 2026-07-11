/**
 * Expense Repository
 *
 * All SQL for the expenses and expense_splits tables.
 * Methods accepting `client` are called inside a transaction.
 * No business logic. No HTTP logic.
 */
import { query } from '../config/database.js';
import { ConflictError } from '../errors/AppError.js';

/**
 * Insert a new expense row inside a transaction.
 * Always called with a pg client — never called outside a transaction.
 *
 * @returns {{ id, group_id, paid_by, description, amount_paise, split_type, created_at }}
 */
export const createExpense = async (client, { groupId, paidBy, description, amountPaise, splitType }) => {
  const { rows } = await client.query(
    `INSERT INTO expenses (group_id, paid_by, description, amount_paise, split_type)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, group_id, paid_by, description, amount_paise, split_type, created_at`,
    [groupId, paidBy, description, amountPaise, splitType]
  );
  return rows[0];
};

/**
 * Insert all expense splits in a single parameterized batch query.
 *
 * Why batch: N individual INSERTs = N round trips, each extending the transaction
 * lock hold window. One multi-row INSERT = one round trip regardless of split count.
 * For typical campus groups (3–20 members) this is the correct choice.
 *
 * @param {object} client - pg pool client (transaction-scoped).
 * @param {Array<{expenseId, userId, sharePaise}>} splits
 * @returns {Array<{ id, expense_id, user_id, share_paise, created_at }>}
 */
export const createExpenseSplitsBatch = async (client, splits) => {
  const values = [];
  const placeholders = splits.map((s, i) => {
    const offset = i * 3;
    values.push(s.expenseId, s.userId, s.sharePaise);
    return `($${offset + 1}, $${offset + 2}, $${offset + 3})`;
  });

  const sql = `
    INSERT INTO expense_splits (expense_id, user_id, share_paise)
    VALUES ${placeholders.join(', ')}
    RETURNING id, expense_id, user_id, share_paise, created_at
  `;

  try {
    const { rows } = await client.query(sql, values);
    return rows;
  } catch (err) {
    // DB-level UNIQUE guard — catches race conditions the service pre-check cannot prevent.
    if (err.code === '23505') throw new ConflictError('Duplicate participant in splits.');
    throw err;
  }
};

/**
 * Fetch a page of expenses for a group, newest first.
 * Joined with payer user details to avoid a secondary lookup.
 *
 * Index: idx_expenses_group_id_created_at satisfies both WHERE and ORDER BY.
 *
 * @returns {Array<{ id, group_id, paid_by, paid_by_name, paid_by_email, description, amount_paise, split_type, created_at }>}
 */
export const findExpensesByGroup = async (groupId, { limit, offset }) => {
  const { rows } = await query(
    `SELECT e.id, e.group_id, e.paid_by, u.name AS paid_by_name, u.email AS paid_by_email,
            e.description, e.amount_paise, e.split_type, e.created_at
     FROM expenses e
     JOIN users u ON e.paid_by = u.id
     WHERE e.group_id = $1
     ORDER BY e.created_at DESC
     LIMIT $2 OFFSET $3`,
    [groupId, limit, offset]
  );
  return rows;
};

/**
 * Count total expenses for a group — used for pagination metadata.
 * Run in parallel with findExpensesByGroup via Promise.all.
 *
 * @returns {number}
 */
export const countExpensesByGroup = async (groupId) => {
  const { rows } = await query(
    'SELECT COUNT(*)::int AS total FROM expenses WHERE group_id = $1',
    [groupId]
  );
  return rows[0].total;
};

/**
 * Find a single expense scoped to a specific group.
 *
 * Why AND group_id: IDOR prevention. A member of group A cannot access
 * an expense belonging to group B by guessing its ID. The group scope is
 * enforced at the SQL level — not just checked in the service.
 *
 * @returns {{ id, group_id, paid_by, paid_by_name, paid_by_email, description, amount_paise, split_type, created_at } | null}
 */
export const findExpenseByIdAndGroup = async (expenseId, groupId) => {
  const { rows } = await query(
    `SELECT e.id, e.group_id, e.paid_by, u.name AS paid_by_name, u.email AS paid_by_email,
            e.description, e.amount_paise, e.split_type, e.created_at
     FROM expenses e
     JOIN users u ON e.paid_by = u.id
     WHERE e.id = $1 AND e.group_id = $2`,
    [expenseId, groupId]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all splits for an expense, joined with user details.
 * Single JOIN — avoids N+1 user lookups per split row.
 *
 * Index: idx_expense_splits_expense_id
 *
 * @returns {Array<{ id, user_id, name, email, share_paise, created_at }>}
 */
export const findSplitsByExpense = async (expenseId) => {
  const { rows } = await query(
    `SELECT es.id, es.user_id, u.name, u.email, es.share_paise, es.created_at
     FROM expense_splits es
     JOIN users u ON es.user_id = u.id
     WHERE es.expense_id = $1
     ORDER BY es.user_id ASC`,
    [expenseId]
  );
  return rows;
};

/**
 * Delete an expense scoped to a group. CASCADE removes its splits automatically.
 *
 * Returns null if the expense does not exist — service converts to NotFoundError.
 *
 * @returns {{ id } | null}
 */
export const deleteExpense = async (expenseId, groupId) => {
  const { rows } = await query(
    'DELETE FROM expenses WHERE id = $1 AND group_id = $2 RETURNING id',
    [expenseId, groupId]
  );
  return rows.length > 0 ? rows[0] : null;
};
