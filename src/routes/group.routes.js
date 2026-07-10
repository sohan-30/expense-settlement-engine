/**
 * Group Routes
 *
 * Middleware order per route:
 *   isAuthenticated → authorize(roles) → validate* → controller
 *
 * authorize() resolves req.membershipRole and enforces the minimum role gate.
 * Fine-grained decisions (e.g., owner cannot remove themselves) stay in the service.
 */
import { Router } from 'express';
import * as groupController from '../controllers/group.controller.js';
import { isAuthenticated } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { ROLES } from '../constants/roles.js';
import {
  validateCreateGroup,
  validateUpdateGroup,
  validateAddMember,
  validateUpdateMemberRole,
  validateGroupIdParam,
  validateMemberParams,
} from '../validators/group.validator.js';

const router = Router();

const { OWNER, ADMIN, MEMBER } = ROLES;

// ---------------------------------------------------------------------------
// Group routes
// ---------------------------------------------------------------------------

// Any authenticated user can create a group.
router.post('/', isAuthenticated, validateCreateGroup, groupController.createGroup);

// Returns all groups where the authenticated user is a member.
router.get('/', isAuthenticated, groupController.getGroups);

router.get('/:groupId', isAuthenticated, validateGroupIdParam, authorize([OWNER, ADMIN, MEMBER]), groupController.getGroup);

router.patch('/:groupId', isAuthenticated, validateUpdateGroup, authorize([OWNER, ADMIN]), groupController.updateGroup);

// ---------------------------------------------------------------------------
// Member routes (nested under /:groupId)
// ---------------------------------------------------------------------------

router.get('/:groupId/members', isAuthenticated, validateGroupIdParam, authorize([OWNER, ADMIN, MEMBER]), groupController.getMembers);

router.post('/:groupId/members', isAuthenticated, validateAddMember, authorize([OWNER, ADMIN]), groupController.addMember);

router.patch('/:groupId/members/:userId', isAuthenticated, validateUpdateMemberRole, authorize([OWNER, ADMIN]), groupController.updateMemberRole);

router.delete('/:groupId/members/:userId', isAuthenticated, validateMemberParams, authorize([OWNER, ADMIN]), groupController.removeMember);

export default router;
