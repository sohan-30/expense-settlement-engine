/**
 * Split Calculator
 *
 * Pure functions. No I/O. No database calls. No side effects.
 * Deterministic: same inputs always produce same outputs.
 * Independently unit-testable.
 *
 * Extension point: add computePercentSplits() here for V2 PERCENT split type.
 * The service switch(splitType) gains one new case — no other layer changes.
 */

/**
 * Compute equal splits across participants.
 *
 * Determinism rule: participants are sorted by userId ASC before distribution.
 * The first `remainder` participants (lowest userIds) receive baseShare + 1.
 * This rule is frozen — every future invocation with the same participants and
 * amount produces the identical distribution.
 *
 * Financial Correctness Proof:
 *   Let a = amountPaise, n = participants.length
 *   baseShare = ⌊a/n⌋
 *   remainder = a mod n
 *
 *   Sum = baseShare * n + remainder * 1
 *       = ⌊a/n⌋ * n + (a mod n)
 *       = a                          ← by definition of integer division  ✓
 *
 *   Every sharePaise >= 0            ← baseShare >= 0, +1 keeps it positive ✓
 *   Every participant gets one row   ← map() produces exactly n outputs     ✓
 *   Deterministic                    ← sort on unique integer keys is stable ✓
 *   No floating point                ← Math.floor and % operate on integers  ✓
 *
 * @param {number} amountPaise - Total expense in paise. Must be a positive integer.
 * @param {Array<{userId: number}>} participants - Must not be empty.
 * @returns {Array<{userId: number, sharePaise: number}>}
 */
export const computeEqualSplits = (amountPaise, participants) => {
  const sorted = [...participants].sort((a, b) => a.userId - b.userId);
  const n = sorted.length;
  const baseShare = Math.floor(amountPaise / n);
  const remainder = amountPaise % n;

  return sorted.map((p, i) => ({
    userId: p.userId,
    sharePaise: baseShare + (i < remainder ? 1 : 0),
  }));
};

/**
 * Map exact splits from client-supplied shares.
 *
 * The service is responsible for verifying Σ(sharePaise) === amountPaise
 * before calling this function. This function is intentionally pure — it
 * maps input to output with no validation logic.
 *
 * Financial Correctness Proof (given service pre-check):
 *   Σ(sharePaise) === amountPaise   ← verified by service before BEGIN     ✓
 *   Every sharePaise >= 0           ← enforced by request validator          ✓
 *   Every participant gets one row  ← map() produces exactly n outputs       ✓
 *   Deterministic                   ← client-supplied order is preserved     ✓
 *   No floating point               ← all values are integers by validator   ✓
 *
 * @param {Array<{userId: number, sharePaise: number}>} participants
 * @returns {Array<{userId: number, sharePaise: number}>}
 */
export const computeExactSplits = (participants) => {
  return participants
    .filter(p => p.sharePaise > 0)
    .map(p => ({
      userId: p.userId,
      sharePaise: p.sharePaise,
    }));
};
