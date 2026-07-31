/**
 * Auth Controller
 *
 * HTTP responsibilities only. Zero business logic.
 * Translates service results into HTTP responses.
 */
import * as authService from '../services/auth.service.js';
import { config } from '../config/env.js';

/**
 * POST /auth/register
 *
 * Why session regeneration before req.logIn():
 * Session fixation — an attacker can obtain a valid session ID before the user
 * logs in (e.g., by visiting a page that creates an anonymous session), then
 * trick the user into authenticating with that same ID. After login, the
 * attacker's known ID is now authenticated. Regenerating the session on
 * authentication creates a new ID, invalidating any pre-auth session the
 * attacker may have planted.
 */
export const register = async (req, res, next) => {
  try {
    const user = await authService.register(req.body);

    req.session.regenerate((regenErr) => {
      if (regenErr) return next(regenErr);

      req.logIn(user, (loginErr) => {
        if (loginErr) return next(loginErr);

        // Content negotiation:
        // Browser form POST (Accept: text/html) → redirect to dashboard
        // API client (Accept: application/json)  → JSON 201 (Postman)
        if (req.accepts('html')) {
          return res.redirect('/dashboard');
        }
        return res.status(201).json({ user });
      });
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /auth/login
 *
 * passport.authenticate('local') has already verified credentials and
 * populated req.user by the time this runs.
 *
 * Why session regeneration here too:
 * Same session fixation risk applies to login. req.user is set by Passport
 * after passport.authenticate, but we regenerate before finalizing the
 * session to ensure the authenticated session carries a fresh ID.
 */
export const login = (req, res, next) => {
  const user = req.user;

  req.session.regenerate((regenErr) => {
    if (regenErr) return next(regenErr);

    req.logIn(user, (loginErr) => {
      if (loginErr) return next(loginErr);

      // Content negotiation:
      // Browser form POST (Accept: text/html) → redirect to dashboard
      // API client (Accept: application/json)  → JSON 200 (Postman)
      if (req.accepts('html')) {
        return res.redirect('/dashboard');
      }
      return res.status(200).json({ user });
    });
  });
};

/**
 * POST /auth/logout
 *
 * Why three steps and not just req.logout():
 * req.logout() only removes passport data from the session object. The session
 * record in the store remains active and the cookie persists on the client —
 * a captured cookie could still be replayed. Full destruction is required.
 */
export const logout = (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);

    req.session.destroy((destroyErr) => {
      if (destroyErr) return next(destroyErr);

      res.clearCookie(config.session.cookieName);

      // Content negotiation (mirrors login/register pattern):
      // Browser form POST (Accept: text/html) → redirect to login
      // API client        (Accept: application/json)  → JSON 200
      //
      // Note: req.accepts() returns the best match. Browser sends
      // text/html first in its Accept list, so html is matched first.
      // Postman/fetch with Accept: application/json hits the JSON branch.
      if (req.accepts('html')) {
        return res.redirect('/auth/login');
      }
      return res.status(200).json({ message: 'Logged out successfully.' });
    });
  });
};

/**
 * GET /auth/me
 *
 * isAuthenticated middleware guarantees req.user is populated.
 * req.user is always the safe projection — no password_hash.
 */
export const getMe = (req, res) => {
  res.status(200).json({ user: req.user });
};

/**
 * GET /auth/google/unsupported
 *
 * 501 rather than 403: the feature is intentionally absent in Version 1,
 * not forbidden to this user specifically.
 */
export const googleUnsupported = (req, res) => {
  res.status(501).json({
    error: 'Google sign-up is intentionally not supported in Version 1. Please register using email and password.',
  });
};
