/**
 * App Configuration
 * Sets up Express with required middleware, view engine, and routes.
 */
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';
import { fileURLToPath } from 'url';
import passport from './config/passport.js';
import { config } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.routes.js';
import groupRoutes from './routes/group.routes.js';
import expenseRoutes from './routes/expense.routes.js';
import balanceRoutes from './routes/balance.routes.js';
import settlementRoutes from './routes/settlement.routes.js';
import pagesRoutes from './routes/pages.routes.js';
import flash from 'connect-flash';
import expressLayouts from 'express-ejs-layouts';
import { setLocals } from './middleware/setLocals.js';
import dbPool from './config/database.js'; // imported to check db connection on health endpoint

// Resolve __dirname in ES Modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
      styleSrc: ["'self'", "https://cdn.jsdelivr.net", "'unsafe-inline'"],
      fontSrc: ["'self'", "https://cdn.jsdelivr.net"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'", "https://cdn.jsdelivr.net"]
    }
  }
}));

// Logging middleware — 'combined' in production (structured for log aggregators),
// 'dev' in development (colorized, concise).
app.use(morgan(config.env === 'production' ? 'combined' : 'dev'));

// Body parsing middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Trust the reverse proxy (e.g., Render, Heroku, AWS ALB) so that express-session
// respects the X-Forwarded-Proto header and sets secure cookies properly.
app.set('trust proxy', 1);

// Session configuration
app.use(session({
  secret: config.session.secret,
  name: config.session.cookieName,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: config.env === 'production',
    httpOnly: true,
    // 'lax' blocks cross-site POST/PUT/DELETE while allowing top-level navigations
    // (e.g., Google OAuth redirects). Baseline CSRF protection for a same-origin frontend.
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000 // 1 day
  }
}));

// Initialize Passport and restore authentication state, if any, from the session
app.use(passport.initialize());
app.use(passport.session());

// Flash messages
app.use(flash());

// Pass variables to all views
app.use(setLocals);

// View engine setup (EJS)
app.use(expressLayouts);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('layout', 'layouts/main');

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Route registration — Pages (HTML) first, then JSON APIs
app.use('/', pagesRoutes);
app.use('/auth', authRoutes);
app.use('/groups', groupRoutes);
app.use('/groups/:groupId/expenses', expenseRoutes);
app.use('/groups/:groupId/settlements', settlementRoutes);
app.use('/groups/:groupId', balanceRoutes);

app.get('/health', async (req, res) => {
  let dbStatus = 'DISCONNECTED';
  try {
    const client = await dbPool.connect();
    await client.query('SELECT 1');
    client.release();
    dbStatus = 'CONNECTED';
  } catch (err) {
    dbStatus = 'DISCONNECTED';
  }

  res.status(dbStatus === 'CONNECTED' ? 200 : 503).json({
    status: 'UP',
    database: dbStatus,
    environment: config.env
  });
});

// Global error handler
app.use(errorHandler);

export default app;
