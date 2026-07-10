/**
 * Passport Configuration
 * Sets up Local and Google OAuth strategies for authentication.
 */
import passport from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import bcrypt from 'bcrypt';
import { config } from './env.js';
import * as userRepository from '../repositories/user.repository.js';

// User serialization
passport.serializeUser((user, done) => {
  done(null, user.id);
});

// User deserialization
passport.deserializeUser(async (id, done) => {
  try {
    const user = await userRepository.findUserById(id);
    if (user) {
      done(null, user);
    } else {
      done(new Error('User not found'), null);
    }
  } catch (err) {
    done(err, null);
  }
});

// Local Strategy
passport.use(new LocalStrategy(
  { usernameField: 'email' },
  async (email, password, done) => {
    try {
      const user = await userRepository.findUserByEmail(email);
      if (!user) {
        return done(null, false, { message: 'Incorrect email or password.' });
      }
      
      const isValid = await bcrypt.compare(password, user.password_hash);
      
      if (!isValid) {
        return done(null, false, { message: 'Incorrect email or password.' });
      }
      
      return done(null, user);
    } catch (err) {
      return done(err);
    }
  }
));

// Google OAuth Strategy
if (config.oauth.google.clientID && config.oauth.google.clientSecret) {
  passport.use(new GoogleStrategy({
      clientID: config.oauth.google.clientID,
      clientSecret: config.oauth.google.clientSecret,
      callbackURL: config.oauth.google.callbackURL
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const email = profile.emails[0].value;
        const user = await userRepository.findUserByEmail(email);
        
        if (user) {
          return done(null, user);
        } else {
          // TODO: Implement Google OAuth user creation
          return done(new Error("Google OAuth user creation not implemented."));
        }
      } catch (err) {
        return done(err);
      }
    }
  ));
}

export default passport;
