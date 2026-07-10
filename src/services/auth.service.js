/**
 * Auth Service
 *
 * Contains all business logic for authentication.
 * Completely independent of Express, HTTP, and Passport.
 * Throws domain errors (AppError subclasses), never HTTP status codes.
 *
 * Session creation is NOT done here — it is an HTTP concern (controller).
 */
import bcrypt from 'bcrypt';
import * as userRepository from '../repositories/user.repository.js';
import { normalizeEmail } from '../utils/email.js';
import { ConflictError } from '../errors/AppError.js';

const BCRYPT_ROUNDS = 12;

/**
 * Register a new user.
 *
 * Why check for duplicates before INSERT:
 * The DB UNIQUE constraint is the final authority, but a pre-check lets us
 * throw a typed ConflictError (→ 409) rather than letting a pg 23505 error
 * bubble up unhandled. The repository's createUser() handles the race-condition
 * window where two concurrent requests both pass this check — it translates
 * the 23505 into the same ConflictError, so the caller always receives a
 * consistent domain error regardless of which path triggered the conflict.
 *
 * @param {Object} params
 * @param {string} params.name
 * @param {string} params.email    - Raw client input. Normalized here.
 * @param {string} params.password - Plaintext. Never stored raw.
 * @returns {Object} { id, name, email, created_at }
 * @throws {ConflictError} If email is already registered.
 */
export const register = async ({ name, email, password }) => {
  const normalizedEmail = normalizeEmail(email);

  const existingUser = await userRepository.findUserByEmail(normalizedEmail);
  if (existingUser) {
    throw new ConflictError('Email already in use.');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  return userRepository.createUser({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
  });
};
