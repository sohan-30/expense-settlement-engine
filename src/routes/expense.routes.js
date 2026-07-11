/**
 * Expense Routes
 *
 * Mounted at /groups/:groupId/expenses with mergeParams: true so that
 * req.params.groupId is accessible to middleware and controllers.
 *
 * Middleware order: isAuthenticated → authorize(roles) → validate* → controller
 *
 * Authorization philosophy:
 * authorize() establishes the minimum role gate.
 * Fine-grained decisions (e.g., member can only delete own expense) live in the service.
 */
import { Router } from 'express';
import * as expenseController from '../controllers/expense.controller.js';
import { isAuthenticated } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { ROLES } from '../constants/roles.js';
import {
  validateCreateExpense,
  validatePagination,
  validateExpenseParams,
} from '../validators/expense.validator.js';

// mergeParams: true gives this router access to :groupId from the parent path
const router = Router({ mergeParams: true });

const { OWNER, ADMIN, MEMBER } = ROLES;

// Any authenticated group member can record or view expenses.
router.post('/', isAuthenticated, authorize([OWNER, ADMIN, MEMBER]), validateCreateExpense, expenseController.createExpense);

router.get('/', isAuthenticated, authorize([OWNER, ADMIN, MEMBER]), validatePagination, expenseController.listExpenses);

router.get('/:expenseId', isAuthenticated, validateExpenseParams, authorize([OWNER, ADMIN, MEMBER]), expenseController.getExpense);

router.get('/:expenseId/splits', isAuthenticated, validateExpenseParams, authorize([OWNER, ADMIN, MEMBER]), expenseController.getExpenseSplits);

// Middleware admits all members; service enforces member-can-only-delete-own rule.
router.delete('/:expenseId', isAuthenticated, validateExpenseParams, authorize([OWNER, ADMIN, MEMBER]), expenseController.deleteExpense);

export default router;
