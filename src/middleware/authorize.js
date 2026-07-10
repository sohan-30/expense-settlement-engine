/**
 * Authorization Middleware
 * Verifies that the authenticated user has the required role for a group.
 */
import * as membershipService from '../services/membership.service.js';

export const authorize = (roles = []) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      // If no specific roles required, just being authenticated is enough
      if (roles.length === 0) return next();

      const groupId = req.params.groupId || req.body.group_id;
      if (!groupId) {
        return res.status(400).json({ error: 'Group context is required for authorization' });
      }

      const userRole = await membershipService.getUserRoleInGroup(req.user.id, groupId);

      if (!userRole) {
        return res.status(403).json({ error: 'Forbidden: Not a member of this group' });
      }

      if (!roles.includes(userRole)) {
        return res.status(403).json({ error: 'Forbidden: Insufficient permissions' });
      }

      next();
    } catch (err) {
      next(err);
    }
  };
};
