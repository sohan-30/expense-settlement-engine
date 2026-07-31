/**
 * Dashboard Page Service
 *
 * Composes data from domain services into exactly what the dashboard EJS
 * template needs. Keeps page-level aggregation out of routes and domain
 * logic out of templates.
 *
 * Architecture:
 *   Route → DashboardPageService → GroupService → Repository → DB
 *
 * Why a PageService layer:
 * As pages start aggregating data from multiple services (groups + recent
 * expenses + balance summaries), putting that composition in the route handler
 * would bloat it. The PageService is the correct home for "what does this
 * page need to display?" — analogous to a ViewModel in MVC.
 */
import * as groupService from '../services/group.service.js';

/**
 * Prepare all data needed to render the dashboard page.
 *
 * @param {number} userId - The authenticated user's ID.
 * @returns {{ groups: Array<{ id, name, created_by, created_at, role }> }}
 */
export const getDashboardData = async (userId) => {
    const groups = await groupService.getGroupsForUser(userId);
    return { groups };
};
