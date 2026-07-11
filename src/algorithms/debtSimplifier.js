/**
 * Debt Simplifier
 *
 * Pure function. No I/O. No side effects. Input is never mutated.
 *
 * Problem: Given a list of net balances (summing to zero), produce a minimal
 * set of transfer suggestions that would bring every balance to zero.
 *
 * Algorithm: Greedy two-pointer.
 *   Sort debtors  by netBalance ASC (most negative first), tie-break userId ASC.
 *   Sort creditors by netBalance DESC (most positive first), tie-break userId ASC.
 *   Pair the largest debtor with the largest creditor, transfer the minimum of
 *   their magnitudes, advance the settled pointer, repeat.
 *
 * Correctness proofs:
 *   Proof 1 — Termination: each step advances at least one pointer. Finite arrays → termination.
 *   Proof 2 — Σ-preservation: each transfer changes debtor by +t and creditor by −t.
 *             Net change to Σ = 0. Starting sum is 0 → ending sum is 0. ∎
 *   See implementation_plan.md §12 Proofs 1 & 2.
 *
 * Determinism: userId ASC tie-breaking on both sorts ensures same input → same output.
 *
 * Complexity: O(U log U) dominated by sort. O(U) two-pointer loop. O(k) space for output.
 *   Where U = number of members, k = number of suggested transfers (≤ U−1).
 */

/**
 * @param {Array<{userId: number, name: string, netBalance: number}>} balances
 * @returns {Array<{fromUserId: number, fromName: string, toUserId: number, toName: string, amountPaise: number}>}
 */
export const simplifyDebts = (balances) => {
  // Copy — never mutate the caller's data
  const working = balances.map(b => ({ ...b }));

  // Separate and sort — members with zero balance contribute nothing
  const debtors = working
    .filter(b => b.netBalance < 0)
    .sort((a, b) => a.netBalance - b.netBalance || a.userId - b.userId);   // most negative first

  const creditors = working
    .filter(b => b.netBalance > 0)
    .sort((a, b) => b.netBalance - a.netBalance || a.userId - b.userId);  // most positive first

  const suggestions = [];
  let i = 0; // debtors pointer
  let j = 0; // creditors pointer

  while (i < debtors.length && j < creditors.length) {
    const debtor   = debtors[i];
    const creditor = creditors[j];

    // Transfer is the smaller of the two magnitudes
    const amount = Math.min(-debtor.netBalance, creditor.netBalance);

    suggestions.push({
      fromUserId:  debtor.userId,
      fromName:    debtor.name,
      toUserId:    creditor.userId,
      toName:      creditor.name,
      amountPaise: amount,
    });

    // Reduce both balances — working copies only, input is untouched
    debtor.netBalance   += amount;
    creditor.netBalance -= amount;

    if (debtor.netBalance === 0)   i++;
    if (creditor.netBalance === 0) j++;
  }

  return suggestions;
};
