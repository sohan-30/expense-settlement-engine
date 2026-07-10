/**
 * Passport Configuration
 *
 * Sets up Local and Google OAuth strategies for authentication.
 *
 * Architectural note — why Passport imports from the repository directly:
 * Passport strategies are framework infrastructure, not business domain logic.
 * Routing strategy callbacks through auth.service would create an awkward
 * dependency between framework configuration and the service layer.
 * The Local Strategy IS the authentication mechanism — it calls the repository
 * and bcrypt directly, which is correct at this layer.
 *
 * normalizeEmail is imported from utils/email.js (not auth.service) to keep
 * Passport independent of the business service layer entirely.
 */
import passport from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import bcrypt from 'bcrypt';
import { config } from './env.js';
import * as userRepository from '../repositories/user.repository.js';
import { normalizeEmail } from '../utils/email.js';

// ---------------------------------------------------------------------------
// Serialization / Deserialization
// ---------------------------------------------------------------------------

// Persist only the user ID in the session — minimal session footprint.
passport.serializeUser((user, done) => {
  done(null, user.id);
});

// On every authenticated request, hydrate req.user from the session-stored ID.
// findUserById returns the safe projection (no password_hash) — this is the
// correct contract for req.user throughout the application.
passport.deserializeUser(async (id, done) => {
  try {
    const user = await userRepository.findUserById(id);
    if (user) {
      done(null, user);
    } else {
      // User was deleted after session was created. Treat session as invalid.
      done(null, false);
    }
  } catch (err) {
    done(err, null);
  }
});

// ---------------------------------------------------------------------------
// Local Strategy (Email + Password)
// ---------------------------------------------------------------------------

passport.use(new LocalStrategy(
  { usernameField: 'email' },
  async (email, password, done) => {
    try {
      // Normalize before lookup — registration always stores lowercase email.
      // Without normalization, 'Alice@gmail.com' would fail to find 'alice@gmail.com'.
      const normalizedEmail = normalizeEmail(email);

      // findUserByEmailWithHash is the ONLY repository method that returns
      // password_hash. It is called here and nowhere else in the codebase.
      const user = await userRepository.findUserByEmailWithHash(normalizedEmail);

      if (!user) {
        // Use the same message for both "not found" and "wrong password" to
        // prevent email enumeration attacks via different error messages.
        return done(null, false, { message: 'Incorrect email or password.' });
      }

      // Null guard: OAuth-only users have no password_hash. They cannot log in
      // with the Local Strategy.
      if (!user.password_hash) {
        return done(null, false, { message: 'Incorrect email or password.' });
      }

      const isValid = await bcrypt.compare(password, user.password_hash);

      if (!isValid) {
        return done(null, false, { message: 'Incorrect email or password.' });
      }

      // Strip password_hash before passing to Passport. req.user must never
      // contain password_hash — enforced here as a final safeguard.
      const { password_hash, ...safeUser } = user;
      return done(null, safeUser);
    } catch (err) {
      return done(err);
    }
  }
));

// ---------------------------------------------------------------------------
// Google OAuth Strategy
// ---------------------------------------------------------------------------

if (config.oauth.google.clientID && config.oauth.google.clientSecret) {
  passport.use(new GoogleStrategy(
    {
      clientID: config.oauth.google.clientID,
      clientSecret: config.oauth.google.clientSecret,
      callbackURL: config.oauth.google.callbackURL,
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        // Guard: Google profiles can theoretically lack a verified email.
        if (!profile.emails || !profile.emails[0] || !profile.emails[0].value) {
          return done(new Error('Google account did not provide a verified email address.'));
        }

        const normalizedEmail = normalizeEmail(profile.emails[0].value);

        const user = await userRepository.findUserByEmail(normalizedEmail);

        if (user) {
          // Existing user — log them in.
          return done(null, user);
        }

        // Google sign-up is intentionally disabled in Version 1.
        // This is a product decision, not a missing feature.
        // done(null, false) signals "authentication declined" — not a system error.
        // The failureRedirect in auth.routes.js handles this with a 501 response.
        return done(null, false, {
          message: 'Google sign-up is intentionally not supported in Version 1. Please register using email and password.',
        });
      } catch (err) {
        return done(err);
      }
    }
  ));
}

export default passport;
