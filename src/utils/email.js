/**
 * Email Utility
 *
 * Why this is a utility, not a service method:
 * Email normalization is a stateless string transformation with no dependency
 * on business rules, the database, or bcrypt. Placing it here allows both
 * auth.service.js and config/passport.js to import it independently without
 * creating an artificial dependency of Passport on the AuthService layer.
 *
 * Consumers:
 *   - auth.service.js (register)
 *   - config/passport.js (Local Strategy, Google Strategy)
 *   - Any future service that stores or looks up emails (password reset, etc.)
 */

/**
 * Normalizes an email address before storage or lookup.
 * Every email entering the system MUST pass through this function.
 *
 * @param {string} email - Raw email from client input.
 * @returns {string} Lowercased and trimmed email.
 */
export function normalizeEmail(email) {
  return email.trim().toLowerCase();
}
