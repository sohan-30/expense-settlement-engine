/**
 * Settlement Routes
 *
 * Mounted at /groups/:groupId with mergeParams: true.
 * Any authenticated group member may create and view settlements.
 */
import { Router } from 'express';
import * as settlementController from '../controllers/settlement.controller.js';
import { isAuthenticated } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validateGroupIdParam } from '../validators/group.validator.js';
import { ROLES } from '../constants/roles.js';
import {
  validateIdempotencyKeyHeader,
  validateCreateSettlement,
  validateSettlementPagination,
} from '../validators/settlement.validator.js';

const router = Router({ mergeParams: true });

const { OWNER, ADMIN, MEMBER } = ROLES;

router.post(
  '/',
  isAuthenticated,
  validateGroupIdParam,
  authorize([OWNER, ADMIN, MEMBER]),
  validateIdempotencyKeyHeader,
  validateCreateSettlement,
  settlementController.createSettlement
);

router.get(
  '/',
  isAuthenticated,
  validateGroupIdParam,
  authorize([OWNER, ADMIN, MEMBER]),
  validateSettlementPagination,
  settlementController.listSettlements
);

export default router;
