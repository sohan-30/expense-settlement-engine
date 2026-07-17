/**
 * Pages Routes — HTML rendering only.
 *
 * These routes serve EJS-rendered HTML pages to the browser.
 * They are separate from the JSON API routes (auth.routes.js, group.routes.js, etc.)
 * which serve Postman / programmatic clients.
 *
 * Rule: No business logic here. Controllers / Services are invoked for data,
 * and that data is passed directly to res.render().
 */
import { Router } from 'express';
import { requireAuth } from '../middleware/authenticate.js';

const router = Router();

// ─── Root ─────────────────────────────────────────────────────────────────────

router.get('/', (req, res) => {
    if (req.isAuthenticated()) {
        return res.redirect('/dashboard');
    }
    res.redirect('/auth/login');
});

// ─── Authentication Pages ─────────────────────────────────────────────────────

router.get('/auth/login', (req, res) => {
    // Already logged in → send to dashboard
    if (req.isAuthenticated()) return res.redirect('/dashboard');
    res.render('pages/auth/login', { pageTitle: 'Sign In' });
});

router.get('/auth/register', (req, res) => {
    // Already logged in → send to dashboard
    if (req.isAuthenticated()) return res.redirect('/dashboard');
    res.render('pages/auth/register', { pageTitle: 'Create Account' });
});

// ─── Protected Pages (Milestone 8.3+) ────────────────────────────────────────

router.get('/dashboard', requireAuth, (req, res) => {
    // Placeholder — will be implemented in Milestone 8.3
    res.render('pages/dashboard/index', { pageTitle: 'Dashboard', groups: [] });
});

export default router;
