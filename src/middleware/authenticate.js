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
 *
 * Cache-Control: no-store prevents the browser from caching authenticated
 * pages. Without this, clicking the back button after logout shows the
 * browser's cached version of the authenticated page. With no-store, the
 * browser always makes a server round-trip, which then redirects correctly
 * to /auth/login.
 */
export const requireAuth = (req, res, next) => {
  if (req.isAuthenticated()) {
    // Prevent browser caching of authenticated pages
    res.setHeader('Cache-Control', 'no-store');
    return next();
  }
  res.redirect('/auth/login');
};
