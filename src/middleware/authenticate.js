/**
 * Authentication Middleware
 * Verifies that a user is logged in via express-session / Passport.
 */

/**
 * isAuthenticated — API guard
 * Returns JSON 401 for unauthenticated requests.
 * Used on all JSON API routes (Postman / programmatic clients).
 */
export const isAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next();
  }
  res.status(401).json({ error: 'Unauthorized. Please log in.' });
};

/**
 * requireAuth — Page guard
 * Redirects unauthenticated browser requests to /auth/login.
 * Used on all HTML page routes (EJS-rendered pages).
 */
export const requireAuth = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next();
  }
  res.redirect('/auth/login');
};
