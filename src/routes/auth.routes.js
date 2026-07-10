/**
 * Auth Routes
 *
 * Wires validators, Passport middleware, and controllers.
 * No business logic — route declarations and middleware ordering only.
 */
import { Router } from 'express';
import passport from 'passport';
import * as authController from '../controllers/auth.controller.js';
import { isAuthenticated } from '../middleware/authenticate.js';
import { validateRegister, validateLogin } from '../validators/auth.validator.js';

const router = Router();

router.post('/register', validateRegister, authController.register);

// Why failWithError: true — this is a JSON API endpoint, not a form.
// With failWithError, Passport calls next(err) on failure so errorHandler
// returns a structured JSON 401 instead of an HTML redirect.
router.post(
  '/login',
  validateLogin,
  passport.authenticate('local', { failWithError: true }),
  authController.login
);

router.post('/logout', isAuthenticated, authController.logout);

router.get('/me', isAuthenticated, authController.getMe);

router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));

router.get(
  '/google/callback',
  passport.authenticate('google', {
    successRedirect: '/',
    failureRedirect: '/auth/google/unsupported',
  })
);

// Explicit 501 for intentionally-disabled Google sign-up (Version 1 product decision).
router.get('/google/unsupported', authController.googleUnsupported);

export default router;
