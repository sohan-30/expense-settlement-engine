/**
 * Auth Routes
 *
 * Defines endpoints for authentication and user sessions.
 * Wires validators, Passport middleware, and controllers together.
 * No business logic here — only route declarations and middleware ordering.
 */
import { Router } from 'express';
import passport from 'passport';
import * as authController from '../controllers/auth.controller.js';
import { isAuthenticated } from '../middleware/authenticate.js';
import { validateRegister, validateLogin } from '../validators/auth.validator.js';

const router = Router();

// ---------------------------------------------------------------------------
// Local Authentication
// ---------------------------------------------------------------------------

// POST /auth/register
// validateRegister checks input shape and password policy before the service runs.
router.post('/register', validateRegister, authController.register);

// POST /auth/login
// validateLogin ensures email and password are present before Passport runs.
// passport.authenticate('local') runs the Local Strategy (see config/passport.js).
// On success: req.user is populated and session is created — controller responds.
// On failure: Passport calls next() with a 401 — errorHandler responds.
router.post(
  '/login',
  validateLogin,
  passport.authenticate('local', {
    // Why not failureRedirect here: this is a JSON API endpoint, not a form.
    // Passport with no failureRedirect calls next() with the failure info,
    // which the errorHandler converts to a proper 401 JSON response.
    failWithError: true,
  }),
  authController.login
);

// POST /auth/logout
// isAuthenticated ensures only authenticated users can hit this endpoint.
router.post('/logout', isAuthenticated, authController.logout);

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

// GET /auth/me
router.get('/me', isAuthenticated, authController.getMe);

// ---------------------------------------------------------------------------
// Google OAuth
// ---------------------------------------------------------------------------

// GET /auth/google — Redirects to Google consent screen.
router.get(
  '/google',
  passport.authenticate('google', { scope: ['profile', 'email'] })
);

// GET /auth/google/callback — Google redirects here after user consents.
// On success: redirect to application root.
// On failure (user not registered): redirect to /auth/google/unsupported.
router.get(
  '/google/callback',
  passport.authenticate('google', {
    successRedirect: '/',
    failureRedirect: '/auth/google/unsupported',
  })
);

// GET /auth/google/unsupported
// Explicit 501 endpoint for the intentionally-disabled Google sign-up flow.
// Reached when a Google account email is not in the users table.
router.get('/google/unsupported', authController.googleUnsupported);

export default router;
