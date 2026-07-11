/**
 * Balance Controller
 *
 * HTTP responsibilities only. Zero business logic. Zero DB access.
 */
import * as balanceService from '../services/balance.service.js';

export const getBalances = async (req, res, next) => {
  try {
    const result = await balanceService.getBalances(req.params.groupId);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const getSettlementSuggestions = async (req, res, next) => {
  try {
    const result = await balanceService.getSettlementSuggestions(req.params.groupId);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};
