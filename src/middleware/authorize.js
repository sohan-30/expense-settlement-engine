/**
 * Authorization Middleware
 *
 * Resolves the authenticated user's role within the requested group and
 * attaches it to req.membershipRole. Downstream controllers pass this value
 * to service methods as `callerRole`, eliminating a second DB roundtrip.
 *
 * Why this middleware imports the repository directly (not a service):
 * The same intentional exception as Passport — this is framework infrastructure
 * performing a single, pure DB lookup with no business logic. Routing through
 * a service would add indirection with no benefit.
 *
 * What this middleware does NOT do:
 * It determines "does this user have one of the required roles to enter this route?"
 * Fine-grained decisions (e.g., "owner cannot remove themselves") stay in the service.
 */
import * as membershipRepository from '../repositories/membership.repository.js';

/**
 * @param {string[]} roles - Allowed roles for this route. Empty = any member.
 */
export const authorize = (roles = []) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Unauthorized.' });
      }

      if (roles.length === 0) return next();

      const groupId = req.params.groupId;
      if (!groupId) {
        return res.status(400).json({ error: 'Group context is required for authorization.' });
      }

      const membership = await membershipRepository.findMembership(req.user.id, groupId);

      if (!membership) {
        // Intentional: return 403, not 404, when the group does not exist or the
        // user has no membership. A 404 would confirm to a non-member that the
        // group ID exists in the system — a form of IDOR (Insecure Direct Object
        // Reference). Treating both cases as "Forbidden" prevents group enumeration.
        return res.status(403).json({ error: 'Forbidden: Not a member of this group.' });
      }

      if (!roles.includes(membership.role)) {
        return res.status(403).json({ error: 'Forbidden: Insufficient permissions.' });
      }

      // Attach the resolved role so controllers can forward it to services
      // without triggering a second membership query.
      req.membershipRole = membership.role;

      next();
    } catch (err) {
      next(err);
    }
  };
};
