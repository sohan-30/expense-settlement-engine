/**
 * Membership Repository
 * Handles database operations for group memberships.
 */
import { query } from '../config/database.js';

export const findMembership = async (userId, groupId) => {
  const { rows } = await query(
    'SELECT role FROM memberships WHERE user_id = $1 AND group_id = $2',
    [userId, groupId]
  );
  return rows.length > 0 ? rows[0] : null;
};
