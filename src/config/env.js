/**
 * Environment Variables Configuration
 * Centralized configuration to load and export environment variables.
 */
import dotenv from 'dotenv';

dotenv.config();

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: process.env.PORT || 3000,
  db: {
    connectionString: process.env.DATABASE_URL,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
  },
  session: {
    secret: process.env.SESSION_SECRET || 'fallback_secret_key',
    // Cookie name must be consistent between app.js (session setup) and
    // auth.controller.js (logout clearCookie). Centralizing it here ensures
    // both sides always reference the same name.
    cookieName: process.env.SESSION_COOKIE_NAME || 'connect.sid',
  },
  oauth: {
    google: {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.GOOGLE_CALLBACK_URL,
    }
  }
};
