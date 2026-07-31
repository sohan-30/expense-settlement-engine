/**
 * Group Repository
 *
 * All SQL for the groups table.
 * Methods that accept a `client` parameter are called inside a transaction.
 */
import { query } from '../config/database.js';

/**
 * Insert a new group row inside a transaction.
 *
 * @param {object} client - pg pool client (required — always called in a transaction).
 * @returns {{ id, name, created_by, created_at, updated_at }}
 */
export const createGroup = async (client, { name, createdBy }) => {
  const { rows } = await client.query(
    'INSERT INTO groups (name, created_by) VALUES ($1, $2) RETURNING id, name, created_by, created_at, updated_at',
    [name, createdBy]
  );
  return rows[0];
};

/**
 * Find a single group by its primary key.
 *
 * @returns {{ id, name, created_by, created_at, updated_at } | null}
 */
export const findGroupById = async (groupId) => {
  const { rows } = await query(
    'SELECT id, name, created_by, created_at, updated_at FROM groups WHERE id = $1',
    [groupId]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all groups where the given user holds a membership.
 * Returns the user's role in each group in a single JOIN query.
 *
 * Why include role here: the dashboard needs to know the user's role per group
 * (e.g., to show admin controls). Fetching it separately would be an N+1.
 *
 * @returns {Array<{ id, name, created_by, created_at, role, member_count }>}
 */
export const findGroupsForUser = async (userId) => {
  const { rows } = await query(
    `SELECT g.id, g.name, g.created_by, g.created_at, m.role,
            (SELECT COUNT(*) FROM memberships mc WHERE mc.group_id = g.id) AS member_count
     FROM groups g
     JOIN memberships m ON g.id = m.group_id
     WHERE m.user_id = $1
     ORDER BY g.created_at DESC`,
    [userId]
  );
  return rows.map(r => ({ ...r, member_count: Number(r.member_count) }));
};

/**
 * Update the name of a group.
 *
 * @returns {{ id, name, created_by, updated_at } | null}
 */
export const updateGroup = async (groupId, { name }) => {
  const { rows } = await query(
    'UPDATE groups SET name = $1, updated_at = now() WHERE id = $2 RETURNING id, name, created_by, updated_at',
    [name, groupId]
  );
  return rows.length > 0 ? rows[0] : null;
};
