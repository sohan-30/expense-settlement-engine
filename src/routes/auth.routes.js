/**
 * Auth Routes
 * Defines endpoints for authentication and user sessions.
 */
import { Router } from 'express';
import passport from 'passport';
import * as authController from '../controllers/auth.controller.js';
import { isAuthenticated } from '../middleware/authenticate.js';

const router = Router();

// Local Auth
router.post('/register', authController.register);
router.post('/login', passport.authenticate('local'), authController.login);
router.post('/logout', isAuthenticated, authController.logout);

// Profile
router.get('/me', isAuthenticated, authController.getMe);

// Google OAuth
router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));
router.get('/google/callback', 
  passport.authenticate('google', { failureRedirect: '/login' }),
  (req, res) => {
    // Successful authentication
    res.redirect('/');
  }
);

export default router;
