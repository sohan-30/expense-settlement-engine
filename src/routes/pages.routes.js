/**
 * Pages Routes — HTML rendering only.
 *
 * These routes serve EJS-rendered HTML pages to the browser.
 * They are separate from the JSON API routes (auth.routes.js, group.routes.js, etc.)
 * which serve Postman / programmatic clients.
 *
 * Architecture:
 *   Route → PageService → Domain Service → Repository → DB
 *
 * Rule: No business logic here. PageServices compose the data; routes wire
 * the guard, the page service call, and res.render().
 */
import { Router } from 'express';
import { requireAuth } from '../middleware/authenticate.js';
import * as dashboardPageService from '../page-services/dashboard.page-service.js';
import * as groupPageService from '../page-services/group.page-service.js';
import { query } from '../config/database.js';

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
    if (req.isAuthenticated()) return res.redirect('/dashboard');
    res.render('pages/auth/login', { pageTitle: 'Sign In', hideGlobalFlash: true });
});

router.get('/auth/register', (req, res) => {
    if (req.isAuthenticated()) return res.redirect('/dashboard');
    res.render('pages/auth/register', { pageTitle: 'Create Account', hideGlobalFlash: true });
});

// ─── Dashboard ────────────────────────────────────────────────────────────────

router.get('/dashboard', requireAuth, async (req, res, next) => {
    try {
        const data = await dashboardPageService.getDashboardData(req.user.id);
        res.render('pages/dashboard/index', {
            pageTitle: 'Dashboard',
            ...data,
        });
    } catch (err) {
        next(err);
    }
});

// ─── Group Detail ─────────────────────────────────────────────────────────────

/**
 * Renders the group detail page with a 5-tab layout.
 * The active tab is determined by ?tab= query parameter.
 * Valid tabs: members (default), expenses, balances, suggestions, history.
 *
 * The route must come BEFORE the JSON API groups routes in app.js because
 * Express matches routes in registration order. Since pages.routes.js is
 * mounted at '/' and group.routes.js at '/groups', there is no conflict —
 * both resolve cleanly.
 */
const VALID_TABS = ['members', 'expenses', 'balances', 'suggestions', 'history'];

router.get('/groups/:groupId', requireAuth, async (req, res, next) => {
    // Content negotiation: if the client explicitly prefers JSON over HTML
    // (e.g. Fetch API or Postman), skip this page route and let group.routes.js handle it.
    if (req.accepts(['html', 'json']) === 'json') {
        return next();
    }

    try {
        const groupId = req.params.groupId;
        const activeTab = VALID_TABS.includes(req.query.tab) ? req.query.tab : 'members';

        const data = await groupPageService.getGroupPageData(
            groupId,
            req.user.id,
            activeTab,
            req.query,
        );

        res.render('pages/group/index', {
            pageTitle: data.group.name,
            activeTab,
            ...data,
        });
    } catch (err) {
        next(err);
    }
});

// ─── User Search API (for Add Member autocomplete) ────────────────────────────

/**
 * GET /api/users/search?q=<email fragment>
 *
 * Why this is in pages.routes.js (not a separate API router):
 * It is exclusively called by the Add Member modal's autocomplete input.
 * It is a UI-support endpoint, not a domain API endpoint. Keeping it here
 * is cleaner than polluting the API layer with a view-only concern.
 *
 * Returns at most 5 results — sufficient for autocomplete UX.
 * AJAX-justified: email lookup while typing is a genuine UX improvement.
 */
router.get('/api/users/search', requireAuth, async (req, res) => {
    const q = (req.query.q || '').trim().toLowerCase();
    if (q.length < 2) {
        return res.json({ users: [] });
    }
    try {
        const { rows } = await query(
            `SELECT id, name, email FROM users
             WHERE LOWER(email) LIKE $1
             ORDER BY email ASC LIMIT 5`,
            [`${q}%`]
        );
        res.json({ users: rows });
    } catch (err) {
        res.status(500).json({ users: [] });
    }
});

export default router;
