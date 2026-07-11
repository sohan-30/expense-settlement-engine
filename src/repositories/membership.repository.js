/**
 * Membership Repository
 *
 * All SQL for the memberships table.
 * Methods that accept a `client` parameter are called inside a transaction
 * (e.g., group creation). Methods without `client` use the shared pool.
 */
import { query } from '../config/database.js';
import { ConflictError } from '../errors/AppError.js';

/**
 * Find a single membership row by userId + groupId.
 * Returns the full row — callers use role, joined_at as needed.
 *
 * @returns {{ id, group_id, user_id, role, joined_at } | null}
 */
export const findMembership = async (userId, groupId) => {
  const { rows } = await query(
    'SELECT id, group_id, user_id, role, joined_at FROM memberships WHERE user_id = $1 AND group_id = $2',
    [userId, groupId]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Insert a new membership row.
 * Accepts an optional pg client for use inside a transaction.
 *
 * Why 23505 catch here: the service pre-checks for duplicate membership, but
 * concurrent requests can both pass that check. The DB UNIQUE constraint is
 * the authority — translating 23505 here keeps the caller clean.
 *
 * @param {object|null} client - pg pool client for transactions, or null for pool query.
 * @returns {{ id, group_id, user_id, role, joined_at }}
 */
export const createMembership = async (client, { groupId, userId, role }) => {
  const sql = 'INSERT INTO memberships (group_id, user_id, role) VALUES ($1, $2, $3) RETURNING id, group_id, user_id, role, joined_at';
  const params = [groupId, userId, role];
  try {
    const { rows } = client
      ? await client.query(sql, params)
      : await query(sql, params);
    return rows[0];
  } catch (err) {
    if (err.code === '23505') throw new ConflictError('User is already a member of this group.');
    throw err;
  }
};

/**
 * Fetch all memberships for a group, joined with user details.
 * Single JOIN query — avoids N+1 lookups for user name/email.
 *
 * @returns {Array<{ id, user_id, role, joined_at, name, email }>}
 */
export const findMembersByGroup = async (groupId) => {
  const { rows } = await query(
    `SELECT m.id, m.user_id, m.role, m.joined_at, u.name, u.email
     FROM memberships m
     JOIN users u ON m.user_id = u.id
     WHERE m.group_id = $1
     ORDER BY m.joined_at ASC`,
    [groupId]
  );
  return rows;
};

/**
 * Update the role of a specific membership.
 *
 * @returns {{ id, group_id, user_id, role, joined_at } | null}
 */
export const updateMemberRole = async (groupId, userId, newRole) => {
  const { rows } = await query(
    'UPDATE memberships SET role = $1 WHERE group_id = $2 AND user_id = $3 RETURNING id, group_id, user_id, role, joined_at',
    [newRole, groupId, userId]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Delete a membership row.
 *
 * @returns {{ id } | null} — null if the row did not exist.
 */
export const deleteMembership = async (groupId, userId) => {
  const { rows } = await query(
    'DELETE FROM memberships WHERE group_id = $1 AND user_id = $2 RETURNING id',
    [groupId, userId]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Load all member userIds for a group into a Set.
 *
 * Why this exists:
 * createExpense must validate that paidBy + every participant is a group member.
 * N individual findMembership() calls = N DB roundtrips. This method pays the
 * cost once: one query, O(1) Set.has() lookups for all subsequent checks.
 *
 * Why Set<number> (not string):
 * pg returns BIGINT columns as strings. Request body contains parsed JSON numbers.
 * Parsing to Number ensures Set.has(userId) works without type coercion surprises.
 *
 * @returns {Set<number>}
 */
export const findMemberIdsByGroup = async (groupId) => {
  const { rows } = await query(
    'SELECT user_id FROM memberships WHERE group_id = $1',
    [groupId]
  );
  return new Set(rows.map(r => Number(r.user_id)));
};
