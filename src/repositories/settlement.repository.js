/**
 * Settlement Repository
 *
 * All SQL for the settlements table.
 * Settlements are immutable — only INSERTs and SELECTs, never UPDATEs.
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
 * IDOR safety: both CTEs filter by group_id — scoped at the SQL level.
 *
 * Note: In Milestone 5, the settlements table is empty. This query returns []
 * correctly — the balance engine defaults all settlement terms to 0 via COALESCE.
 * When Milestone 6 writes settlements, this query automatically reflects them.
 * Zero changes to this method required.
 *
 * @returns {Array<{ user_id: string, total_sent: string, total_received: string }>}
 *          pg returns BIGINT as strings — caller converts to Number.
 */
export const findSettlementAggregates = async (groupId) => {
  const { rows } = await query(
    `WITH sent AS (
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
     ORDER BY user_id ASC`,
    [groupId]
  );
  return rows;
};
