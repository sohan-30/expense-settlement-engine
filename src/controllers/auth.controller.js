/**
 * Auth Controller
 *
 * HTTP responsibilities only. Zero business logic.
 *
 * Translates:
 *   Incoming HTTP request → service call → outgoing HTTP response.
 *
 * What this controller does NOT do:
 *   - Hash passwords.
 *   - Query the database.
 *   - Contain any conditional business rules.
 *   - Return password_hash in any response.
 */
import * as authService from '../services/auth.service.js';

/**
 * POST /auth/register
 *
 * Delegates registration to authService.register().
 * On success, establishes the session via req.logIn() — this is an HTTP
 * concern and deliberately belongs in the controller, not the service.
 */
export const register = async (req, res, next) => {
  try {
    const user = await authService.register(req.body);

    // req.logIn() is Passport's method to serialize the user into the session.
    // We call it explicitly here because the registration flow does not go
    // through passport.authenticate() middleware — the service creates the user
    // and the controller establishes the session.
    req.logIn(user, (err) => {
      if (err) return next(err);
      return res.status(201).json({ user });
    });
  } catch (err) {
    // Domain errors (ConflictError → 409) are forwarded to the global
    // errorHandler which reads err.statusCode set by AppError.
    next(err);
  }
};

/**
 * POST /auth/login
 *
 * By the time this controller runs, passport.authenticate('local') middleware
 * has already verified credentials, called req.logIn(), and populated req.user.
 * This controller simply confirms success and returns the authenticated user.
 */
export const login = (req, res) => {
  // req.user is the safe projection from deserializeUser — no password_hash.
  res.status(200).json({ user: req.user });
};

/**
 * POST /auth/logout
 *
 * Three-step logout to ensure complete session destruction:
 *   1. req.logout()          — Removes passport user data from session object.
 *   2. req.session.destroy() — Deletes the session record from the store.
 *   3. res.clearCookie()     — Removes the session cookie from the client.
 *
 * Why not just req.logout():
 * req.logout() only removes req.session.passport.user. The session record
 * in the store remains active and the cookie persists on the client, meaning
 * a captured cookie could still be replayed. Full destruction is required.
 */
export const logout = (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);

    req.session.destroy((destroyErr) => {
      if (destroyErr) return next(destroyErr);

      // Clear the session cookie from the browser. The cookie name 'connect.sid'
      // is the express-session default — must match the session config in app.js.
      res.clearCookie('connect.sid');
      return res.status(200).json({ message: 'Logged out successfully.' });
    });
  });
};

/**
 * GET /auth/me
 *
 * isAuthenticated middleware guarantees req.user is populated before this runs.
 * req.user is always the safe projection — no password_hash.
 */
export const getMe = (req, res) => {
  res.status(200).json({ user: req.user });
};

/**
 * GET /auth/google/unsupported
 *
 * Explicit product decision endpoint for Version 1.
 * Google sign-up is intentionally disabled — accounts must be created via
 * email/password registration. Existing accounts can log in via Google.
 *
 * Returns 501 (Not Implemented) rather than 403 (Forbidden) because
 * the feature itself is not implemented, not because the user is unauthorized.
 */
export const googleUnsupported = (req, res) => {
  res.status(501).json({
    error: 'Google sign-up is intentionally not supported in Version 1. Please register using email and password.',
  });
};
