/**
 * Expense Controller
 *
 * HTTP responsibilities only. Zero business logic.
 * Passes req.membershipRole to service methods that need it for fine-grained auth.
 */
import * as expenseService from '../services/expense.service.js';

export const createExpense = async (req, res, next) => {
  try {
    const result = await expenseService.createExpense(req.params.groupId, req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
};

export const listExpenses = async (req, res, next) => {
  try {
    const result = await expenseService.listExpenses(req.params.groupId, req.query);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const getExpense = async (req, res, next) => {
  try {
    const expense = await expenseService.getExpense(req.params.groupId, req.params.expenseId);
    res.status(200).json({ expense });
  } catch (err) {
    next(err);
  }
};

export const getExpenseSplits = async (req, res, next) => {
  try {
    const splits = await expenseService.getExpenseSplits(req.params.groupId, req.params.expenseId);
    res.status(200).json({ splits });
  } catch (err) {
    next(err);
  }
};

export const deleteExpense = async (req, res, next) => {
  try {
    // req.membershipRole is set by authorize middleware.
    // The service uses it to distinguish owner/admin (delete any) vs member (own only).
    const result = await expenseService.deleteExpense(
      req.user.id,
      req.membershipRole,
      req.params.groupId,
      req.params.expenseId
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};
