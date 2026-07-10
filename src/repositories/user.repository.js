/**
 * User Repository
 *
 * The ONLY layer allowed to communicate with the users table.
 * No business logic. No HTTP logic. Returns domain data only.
 *
 * Repository method design:
 *
 *   findUserById()            — Safe projection. No password_hash.
 *                               Used by Passport deserializeUser on every request.
 *
 *   findUserByEmail()         — Safe projection. No password_hash.
 *                               Used by auth.service to check for duplicate emails.
 *
 *   findUserByEmailWithHash() — Privileged projection. Includes password_hash.
 *                               ONLY called from Passport Local Strategy for
 *                               bcrypt comparison. No other caller may use this.
 *                               The name makes the elevated privilege explicit.
 *
 *   createUser()              — Inserts a new user. Returns safe projection.
 *                               Never returns password_hash.
 */
import { query } from '../config/database.js';
import { ConflictError } from '../errors/AppError.js';


/**
 * Find a user by their primary key.
 * Returns the safe projection (no password_hash).
 *
 * @param {number|string} id
 * @returns {Object|null} { id, name, email, created_at } or null
 */
export const findUserById = async (id) => {
  const { rows } = await query(
    'SELECT id, name, email, created_at FROM users WHERE id = $1',
    [id]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Find a user by their normalized email address.
 * Returns the safe projection (no password_hash).
 * Callers must pass a normalized email (see utils/email.js).
 *
 * @param {string} normalizedEmail
 * @returns {Object|null} { id, name, email, created_at } or null
 */
export const findUserByEmail = async (normalizedEmail) => {
  const { rows } = await query(
    'SELECT id, name, email, created_at FROM users WHERE email = $1',
    [normalizedEmail]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Find a user by their normalized email address — privileged projection.
 * Includes password_hash for bcrypt comparison.
 *
 * IMPORTANT: Only the Passport Local Strategy may call this method.
 * No controller, service, or other repository consumer should ever
 * call this. The naming convention enforces this constraint visually.
 *
 * @param {string} normalizedEmail
 * @returns {Object|null} { id, name, email, password_hash, created_at } or null
 */
export const findUserByEmailWithHash = async (normalizedEmail) => {
  const { rows } = await query(
    'SELECT id, name, email, password_hash, created_at FROM users WHERE email = $1',
    [normalizedEmail]
  );
  return rows.length > 0 ? rows[0] : null;
};

/**
 * Insert a new user into the users table.
 * Returns the safe projection — never returns password_hash.
 * The password_hash is written but never read back by this method.
 *
 * On UNIQUE constraint violation (duplicate email), pg will throw an error
 * with code '23505'. This is caught and converted to a ConflictError by
 * auth.service before reaching this repository — but the DB constraint
 * acts as a final safety net.
 *
 * @param {Object} params
 * @param {string} params.name
 * @param {string} params.email - Must already be normalized.
 * @param {string} params.passwordHash - bcrypt hash string.
 * @returns {Object} { id, name, email, created_at }
 */
export const createUser = async ({ name, email, passwordHash }) => {
  try {
    const { rows } = await query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, created_at`,
      [name, email, passwordHash]
    );
    return rows[0];
  } catch (err) {
    // PostgreSQL UNIQUE violation. The service pre-checks for duplicates, but
    // two concurrent registrations can both pass that check before either INSERT
    // commits. The DB constraint is the authoritative guard — we translate its
    // error here so the caller receives a typed ConflictError, not a raw pg exception.
    if (err.code === '23505') {
      throw new ConflictError('Email already in use.');
    }
    throw err;
  }
};
