/**
 * Balance Routes
 *
 * Mounted at /groups/:groupId with mergeParams: true so that
 * req.params.groupId is accessible throughout the request.
 *
 * Any authenticated group member may view balances and settlement suggestions.
 * Financial transparency is a core feature — every member has a legitimate
 * need to know what they owe or are owed within the group.
 */
import { Router } from 'express';
import * as balanceController from '../controllers/balance.controller.js';
import { isAuthenticated } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validateGroupIdParam } from '../validators/group.validator.js';
import { ROLES } from '../constants/roles.js';

const router = Router({ mergeParams: true });

const { OWNER, ADMIN, MEMBER } = ROLES;

router.get(
  '/balances',
  isAuthenticated,
  validateGroupIdParam,
  authorize([OWNER, ADMIN, MEMBER]),
  balanceController.getBalances
);

router.get(
  '/settlements/suggestions',
  isAuthenticated,
  validateGroupIdParam,
  authorize([OWNER, ADMIN, MEMBER]),
  balanceController.getSettlementSuggestions
);

export default router;
