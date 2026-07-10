/**
 * Authentication Middleware
 * Verifies that a user is logged in via express-session / Passport.
 */
export const isAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next();
  }
  res.status(401).json({ error: 'Unauthorized. Please log in.' });
};
