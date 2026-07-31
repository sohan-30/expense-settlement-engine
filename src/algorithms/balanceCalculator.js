/**
 * Balance Calculator
 *
 * Pure function. No I/O. No side effects.
 * Maps an array of LedgerRows to an array of Balance DTOs.
 *
 * Input:  LedgerRow[]  — per-member aggregated financial data
 * Output: Balance[]    — per-member net financial position
 *
 * LedgerRow: { userId, name, totalPaid, totalShare, totalSent, totalReceived }
 * Balance:   { userId, name, netBalance }
 *
 * Positive netBalance → member is owed money.
 * Negative netBalance → member owes money.
 * Zero netBalance     → member is settled.
 *
 * Correctness guarantee:
 *   Σ(netBalance) = 0 for any correct ledger (proven from INV-E8).
 *   See implementation_plan.md §12 Proof 1.
 */

/**
 * @param {Array<{userId: number, name: string, totalPaid: number, totalShare: number, totalSent: number, totalReceived: number}>} ledgerRows
 * @returns {Array<{userId: number, name: string, netBalance: number}>}
 */
export const computeBalances = (ledgerRows) => {
  return ledgerRows.map(row => ({
    userId:     row.userId,
    name:       row.name,
    // When I pay for an expense (totalPaid) or send a settlement (totalSent),
    // the group owes me more money (my netBalance increases).
    // When I consume a share (totalShare) or receive a settlement (totalReceived),
    // the group owes me less / I owe the group more (my netBalance decreases).
    netBalance: row.totalPaid - row.totalShare + row.totalSent - row.totalReceived,
  }));
};
