/**
 * Balance Service
 *
 * Orchestrates three domain repositories and two pure algorithms to produce
 * balance and settlement suggestion views.
 *
 * No writes. No locks. No transactions. Pure read-only orchestration.
 *
 * §15 Balance Engine Rule: SQL aggregates. JavaScript optimizes.
 * PostgreSQL performs SUM/GROUP BY → O(U) aggregated rows on the wire.
 * JavaScript runs sorting + greedy → O(U log U).
 *
 * computeBalances() is intentionally exposed as a named public method.
 * Milestone 6 SettlementService will call it to verify outstanding debt
 * before recording a transfer. Zero redesign required.
 */
import * as membershipRepository from '../repositories/membership.repository.js';
import * as expenseRepository from '../repositories/expense.repository.js';
import * as settlementRepository from '../repositories/settlement.repository.js';
import { computeBalances as calculateBalances } from '../algorithms/balanceCalculator.js';
import { simplifyDebts } from '../algorithms/debtSimplifier.js';

// ---------------------------------------------------------------------------
// Internal: build LedgerRow DTOs from three repository results
// ---------------------------------------------------------------------------

/**
 * Merge three domain result sets into LedgerRow DTOs.
 *
 * Members are the authoritative list. Expense and settlement aggregates
 * are looked up by userId — missing entries default to 0.
 *
 * Why Number() on BIGINT strings:
 * pg returns BIGINT as JavaScript strings. Conversion to Number is safe because
 * project constraints (campus group expenses) guarantee values far below
 * Number.MAX_SAFE_INTEGER (~9 × 10^15 paise ≈ ₹90 trillion).
 *
 * @returns {Array<{userId, name, totalPaid, totalShare, totalSent, totalReceived}>}
 */
const buildLedgerRows = (members, expenseAgg, settlementAgg) => {
  // Build O(1) lookup maps keyed by user_id (as number)
  const expenseMap    = new Map(expenseAgg.map(r    => [Number(r.user_id), r]));
  const settlementMap = new Map(settlementAgg.map(r => [Number(r.user_id), r]));

  return members.map(m => {
    const uid = Number(m.user_id);
    const exp = expenseMap.get(uid);
    const stl = settlementMap.get(uid);

    return {
      userId:        uid,
      name:          m.name,
      totalPaid:     Number(exp?.total_paid     ?? 0),
      totalShare:    Number(exp?.total_share    ?? 0),
      totalSent:     Number(stl?.total_sent     ?? 0),
      totalReceived: Number(stl?.total_received ?? 0),
    };
  });
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Compute net balances for all group members.
 *
 * Fires three domain repository queries in parallel (Promise.all).
 * Wall-clock time = max(q1, q2, q3), not q1 + q2 + q3.
 *
 * Exposed as a named public method so SettlementService (Milestone 6)
 * can call balanceService.computeBalances(groupId) to verify debt
 * before recording a settlement — without duplicating the balance pipeline.
 *
 * @returns {Array<{userId: number, name: string, netBalance: number}>}
 */
export const computeBalances = async (groupId) => {
  const [members, expenseAgg, settlementAgg] = await Promise.all([
    membershipRepository.findMembersByGroup(groupId),
    expenseRepository.findExpenseAggregates(groupId),
    settlementRepository.findSettlementAggregates(groupId),
  ]);

  const ledgerRows = buildLedgerRows(members, expenseAgg, settlementAgg);
  const balances = calculateBalances(ledgerRows);

  // Defensive assertion: Σ(netBalance) must always be 0.
  // If this fires, the write-time invariant (INV-E8) was somehow bypassed,
  // or there is a mathematical bug in the Balance Engine.
  const sum = balances.reduce((acc, b) => acc + b.netBalance, 0);
  if (sum !== 0) {
    throw new Error(`Balance invariant violated: sum is ${sum}, expected 0.`);
  }

  return balances;
};

/**
 * Return net balances for API response.
 * authorize middleware confirms group membership before this runs.
 */
export const getBalances = async (groupId) => {
  const balances = await computeBalances(groupId);
  return { balances };
};

/**
 * Return settlement suggestions for API response.
 * Reuses computeBalances() — no additional DB queries.
 */
export const getSettlementSuggestions = async (groupId) => {
  const balances = await computeBalances(groupId);
  const suggestions = simplifyDebts(balances);
  return { suggestions };
};
