/**
 * Auth Service
 *
 * Contains all business logic for authentication.
 * This layer is completely independent of Express, HTTP, and Passport.
 * It throws domain errors (AppError subclasses), never HTTP status codes.
 * The controller layer translates results into HTTP responses.
 *
 * What this service does NOT do:
 *   - Call req.logIn() — session creation is an HTTP concern (controller).
 *   - Know about req/res objects.
 *   - Return password_hash in any form.
 */
import bcrypt from 'bcrypt';
import * as userRepository from '../repositories/user.repository.js';
import { normalizeEmail } from '../utils/email.js';
import { ConflictError } from '../errors/AppError.js';

const BCRYPT_ROUNDS = 12;

/**
 * Register a new user.
 *
 * Flow:
 *   1. Normalize email (single source of truth via utils/email.js).
 *   2. Check for duplicate email. Throw ConflictError before hitting the DB
 *      UNIQUE constraint — gives a clean 409 instead of a pg exception.
 *   3. Hash password with bcrypt (12 rounds).
 *   4. Persist user. Return the safe projection.
 *
 * Why check duplicates in the service before INSERT:
 * The DB UNIQUE constraint is the final safety net, but we check first to
 * produce a predictable, typed ConflictError that the error handler can map
 * to exactly 409. Letting the pg error bubble up and parsing its code (23505)
 * in the controller would leak database internals into the HTTP layer.
 *
 * @param {Object} params
 * @param {string} params.name
 * @param {string} params.email  - Raw client input. Normalized here.
 * @param {string} params.password - Plaintext. Hashed here, never stored raw.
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

  const user = await userRepository.createUser({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
  });

  // user is the safe projection from createUser — no password_hash included.
  return user;
};
