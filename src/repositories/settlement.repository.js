/**
 * Settlement Repository
 *
 * All SQL for the settlements table.
 *
 * Immutability contract (same as ExpenseRepository):
 *   INSERT  ✅
 *   SELECT  ✅
 *   UPDATE  ❌  Never — settlements are immutable historical records.
 *   DELETE  ❌  Never — settlements are immutable historical records.
 *
 * Methods accepting a client are called inside a transaction.
 * Methods without a client use the shared pool.
 */
import { query } from '../config/database.js';

/**
 * Aggregate settlement totals per user for the Balance Engine.
 *
 * Returns per-user total sent (from_user) and total received (to_user)
 * for all settlements within a group.
 *
 * Why FULL OUTER JOIN:
 * A user who only sent (never received) is in `sent` but not `received`.
 * A user who only received (never sent) is in `received` but not `sent`.
 * FULL OUTER JOIN + COALESCE handles both correctly.
 *
 * Accepts an optional pg client for transaction-scoped reads inside the
 * settlement flow. Object destructuring allows future extension (tenantId, etc.)
 *
 * IDOR safety: both CTEs filter by group_id — scoped at the SQL level.
 *
 * @param {{ groupId: number|string, client?: object }} options
 * @returns {Array<{ user_id: string, total_sent: string, total_received: string }>}
 *          pg returns BIGINT as strings — caller converts to Number.
 */
export const findSettlementAggregates = async ({ groupId, client } = {}) => {
  const sql = `WITH sent AS (
       SELECT from_user AS user_id, SUM(amount_paise) AS total_sent
       FROM settlements
       WHERE group_id = $1
       GROUP BY from_user
     ),
     received AS (
       SELECT to_user AS user_id, SUM(amount_paise) AS total_received
       FROM settlements
       WHERE group_id = $1
       GROUP BY to_user
     )
     SELECT
       COALESCE(s.user_id, r.user_id) AS user_id,
       COALESCE(s.total_sent,     0)  AS total_sent,
       COALESCE(r.total_received, 0)  AS total_received
     FROM sent s
     FULL OUTER JOIN received r ON s.user_id = r.user_id
     ORDER BY user_id ASC`;
  const params = [groupId];
  const { rows } = client
    ? await client.query(sql, params)
    : await query(sql, params);
  return rows.map(r => ({
    ...r,
    total_sent: Number(r.total_sent),
    total_received: Number(r.total_received)
  }));
};

/**
 * Insert an immutable settlement record inside a transaction.
 * Always called with a pg client — never called outside a transaction.
 *
 * @param {object} client - pg pool client (transaction-scoped, required)
 * @param {{ groupId, fromUser, toUser, amountPaise, createdBy }} data
 * @returns {{ id, group_id, from_user, to_user, amount_paise, created_by, created_at }}
 */
export const insertSettlement = async (client, { groupId, fromUser, toUser, amountPaise, createdBy }) => {
  const { rows } = await client.query(
    `INSERT INTO settlements (group_id, from_user, to_user, amount_paise, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, group_id, from_user, to_user, amount_paise, created_by, created_at`,
    [groupId, fromUser, toUser, amountPaise, createdBy]
  );
  return { ...rows[0], amount_paise: Number(rows[0].amount_paise) };
};

/**
 * Fetch a page of settlements for a group, newest first.
 * Run in parallel with countSettlementsByGroup via Promise.all for pagination.
 *
 * Index: idx_settlements_group_id_created_at satisfies both WHERE and ORDER BY.
 *
 * @returns {Array<{ id, group_id, from_user, from_name, to_user, to_name, amount_paise, created_at }>}
 */
export const findSettlementsByGroup = async (groupId, { limit, offset }) => {
  const { rows } = await query(
    `SELECT s.id, s.group_id,
            s.from_user, fu.name AS from_name,
            s.to_user, tu.name AS to_name,
            s.amount_paise, s.created_at
     FROM settlements s
     JOIN users fu ON s.from_user = fu.id
     JOIN users tu ON s.to_user   = tu.id
     WHERE s.group_id = $1
     ORDER BY s.created_at DESC
     LIMIT $2 OFFSET $3`,
    [groupId, limit, offset]
  );
  return rows.map(r => ({ ...r, amount_paise: Number(r.amount_paise) }));
};

/**
 * Count total settlements for a group — used for pagination metadata.
 * Run in parallel with findSettlementsByGroup via Promise.all.
 *
 * @returns {number}
 */
export const countSettlementsByGroup = async (groupId) => {
  const { rows } = await query(
    'SELECT COUNT(*)::int AS total FROM settlements WHERE group_id = $1',
    [groupId]
  );
  return rows[0].total;
};
