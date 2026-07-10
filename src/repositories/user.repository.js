/**
 * User Repository
 * Handles all database operations related to the users table.
 */
import { query } from '../config/database.js';

export const findUserById = async (id) => {
  const { rows } = await query('SELECT id, email, name FROM users WHERE id = $1', [id]);
  return rows.length > 0 ? rows[0] : null;
};

export const findUserByEmail = async (email) => {
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [email]);
  return rows.length > 0 ? rows[0] : null;
};
