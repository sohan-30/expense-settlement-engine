/**
 * Settlement Controller
 *
 * HTTP concerns only. Zero business logic. Zero DB access.
 * Extracts idempotency key from header, delegates to service, maps status code.
 */
import * as settlementService from '../services/settlement.service.js';

export const createSettlement = async (req, res, next) => {
  try {
    const idempotencyKey = req.headers['x-idempotency-key'];
    const groupId = req.params.groupId;
    const requesterId = req.user.id;
    const { toUserId, amountPaise } = req.body;

    const { settlement, statusCode } = await settlementService.createSettlement(
      requesterId,
      groupId,
      { toUserId, amountPaise, idempotencyKey }
    );

    res.status(statusCode).json({ settlement });
  } catch (err) {
    next(err);
  }
};

export const listSettlements = async (req, res, next) => {
  try {
    const { page, limit } = req.pagination;
    const result = await settlementService.listSettlements(req.params.groupId, { page, limit });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};
