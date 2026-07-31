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
  return { ...rows[0], amount_paise: Number(rows[0].amount_paise) };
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
    return rows.map(r => ({ ...r, share_paise: Number(r.share_paise) }));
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
  return rows.map(r => ({ ...r, amount_paise: Number(r.amount_paise) }));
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
  return rows.length > 0 ? { ...rows[0], amount_paise: Number(rows[0].amount_paise) } : null;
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
  return rows.map(r => ({ ...r, share_paise: Number(r.share_paise) }));
};

/**
 * Fetch all splits for a batch of expenses in a single query.
 * Used by the expenses tab to embed split data for the Details modal
 * without N+1 per-expense fetches.
 *
 * Returns a Map keyed by expense_id → Array<{ user_id, name, share_paise }>
 *
 * @param {number[]} expenseIds
 * @returns {Map<number, Array>}
 */
export const findSplitsByExpenseIds = async (expenseIds) => {
  if (!expenseIds || expenseIds.length === 0) return new Map();
  const { rows } = await query(
    `SELECT es.expense_id, es.user_id, u.name, es.share_paise
     FROM expense_splits es
     JOIN users u ON es.user_id = u.id
     WHERE es.expense_id = ANY($1)
     ORDER BY es.expense_id, es.user_id ASC`,
    [expenseIds]
  );
  const map = new Map();
  for (const r of rows) {
    const key = Number(r.expense_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ user_id: Number(r.user_id), name: r.name, share_paise: Number(r.share_paise) });
  }
  return map;
};

export const deleteExpense = async (expenseId, groupId) => {
  const { rows } = await query(
    'DELETE FROM expenses WHERE id = $1 AND group_id = $2 RETURNING id',
    [expenseId, groupId]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Check whether any settlement in the group involves a participant of this expense.
 *
 * "Participant" means:
 *   a) The payer (expense.paid_by)
 *   b) Any user who has a split share in expense_splits
 *
 * If TRUE → the expense is settlement-locked and cannot be deleted.
 * This preserves ledger consistency: once a payment has been made that
 * was computed from this expense, removing the expense would corrupt
 * the balance history.
 *
 * @param {number|string} expenseId
 * @param {number|string} groupId
 * @returns {boolean}
 */
export const hasSettlementsForExpense = async (expenseId, groupId) => {
  const { rows } = await query(
    `SELECT 1
     FROM settlements s
     WHERE s.group_id = $2
       AND (
         s.from_user IN (
           SELECT paid_by FROM expenses WHERE id = $1 AND group_id = $2
           UNION
           SELECT user_id FROM expense_splits WHERE expense_id = $1
         )
         OR
         s.to_user IN (
           SELECT paid_by FROM expenses WHERE id = $1 AND group_id = $2
           UNION
           SELECT user_id FROM expense_splits WHERE expense_id = $1
         )
       )
     LIMIT 1`,
    [expenseId, groupId]
  );
  return rows.length > 0;
};

/**
 * Aggregate expense and split totals per user for the Balance Engine.
 *
 * Why this lives in expenseRepository:
 * expense_splits is an Aggregate of Expense — it has no meaningful existence
 * outside its parent expense. Querying split aggregates here is architecturally
 * correct; there is no standalone "split repository" domain.
 *
 * Why FULL OUTER JOIN:
 * A member who only paid (never appeared in splits) is in `paid` but not `owed`.
 * A member who only has split shares (never paid) is in `owed` but not `paid`.
 * FULL OUTER JOIN + COALESCE handles both. LEFT JOIN would silently drop one case.
 *
 * Accepts an optional pg client for use inside a transaction.
 * Object destructuring allows future extension without signature changes.
 *
 * IDOR safety: both CTEs filter by group_id — scoped at the SQL level.
 *
 * @param {{ groupId: number|string, client?: object }} options
 * @returns {Array<{ user_id: string, total_paid: string, total_share: string }>}
 *          pg returns BIGINT as strings — caller converts to Number.
 */
export const findExpenseAggregates = async ({ groupId, client } = {}) => {
  const sql = `WITH paid AS (
       SELECT paid_by AS user_id, SUM(amount_paise) AS total_paid
       FROM expenses
       WHERE group_id = $1
       GROUP BY paid_by
     ),
     owed AS (
       SELECT es.user_id, SUM(es.share_paise) AS total_share
       FROM expense_splits es
       JOIN expenses e ON es.expense_id = e.id
       WHERE e.group_id = $1
       GROUP BY es.user_id
     )
     SELECT
       COALESCE(p.user_id, o.user_id) AS user_id,
       COALESCE(p.total_paid,  0)     AS total_paid,
       COALESCE(o.total_share, 0)     AS total_share
     FROM paid p
     FULL OUTER JOIN owed o ON p.user_id = o.user_id
     ORDER BY user_id ASC`;
  const params = [groupId];
  const { rows } = client
    ? await client.query(sql, params)
    : await query(sql, params);
  return rows.map(r => ({
    ...r,
    total_paid: Number(r.total_paid),
    total_share: Number(r.total_share)
  }));
};

