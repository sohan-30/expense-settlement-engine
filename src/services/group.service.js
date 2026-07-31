/**
 * Group Service
 *
 * Enforces all business invariants for Groups and Memberships.
 * Completely independent of Express, HTTP, and Passport.
 * Throws domain errors (AppError subclasses), never HTTP status codes.
 *
 * callerRole is provided by the controller from req.membershipRole (set by
 * authorize middleware). This avoids a second DB roundtrip to re-resolve the
 * caller's role for authorization checks already performed by middleware.
 */
import { getClient } from '../config/database.js';
import * as groupRepository from '../repositories/group.repository.js';
import * as membershipRepository from '../repositories/membership.repository.js';
import * as userRepository from '../repositories/user.repository.js';
import * as balanceService from './balance.service.js';
import { ROLES } from '../constants/roles.js';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  NotImplementedError,
} from '../errors/AppError.js';

// ---------------------------------------------------------------------------
// Group operations
// ---------------------------------------------------------------------------

/**
 * Create a group and atomically bind the creator as owner.
 *
 * Why transaction: if the membership INSERT fails after the group INSERT commits,
 * a group exists with zero owners — a permanent invariant violation.
 * Both writes succeed or neither does.
 */
export const createGroup = async (requesterId, { name }) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const group = await groupRepository.createGroup(client, {
      name: name.trim(),
      createdBy: requesterId,
    });

    const membership = await membershipRepository.createMembership(client, {
      groupId: group.id,
      userId: requesterId,
      role: ROLES.OWNER,
    });

    await client.query('COMMIT');
    return { group, membership };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Return all groups where the requester holds a membership.
 * The repository JOIN includes the user's role per group — no N+1.
 */
export const getGroupsForUser = async (requesterId) => {
  return groupRepository.findGroupsForUser(requesterId);
};

/**
 * Return a single group.
 *
 * Security note — intentional 403 for non-existent groups:
 * authorize() middleware runs before this service call. It queries the memberships
 * table for the requester. If the group does not exist, no membership row exists,
 * so authorize() returns 403 — not 404. This is intentional IDOR prevention:
 * a 404 would confirm to a non-member that the group ID exists in the system.
 * The findGroupById call below handles the legitimate (but theoretically unreachable
 * via the route) case where a group is deleted mid-request after authorize ran.
 */
export const getGroupById = async (groupId) => {
  const group = await groupRepository.findGroupById(groupId);
  if (!group) throw new NotFoundError('Group not found.');
  return group;
};

/**
 * Update a group's name.
 *
 * Why no pre-SELECT here:
 * updateGroup() uses UPDATE...RETURNING and returns null if the row does not exist.
 * One query instead of SELECT + UPDATE — same behavior, one fewer roundtrip.
 */
export const updateGroup = async (groupId, { name }) => {
  const group = await groupRepository.updateGroup(groupId, { name: name.trim() });
  if (!group) throw new NotFoundError('Group not found.');
  return group;
};

// ---------------------------------------------------------------------------
// Membership operations
// ---------------------------------------------------------------------------

/**
 * Return all members of a group with user details.
 *
 * Security note — same intentional 403 behavior as getGroupById:
 * authorize() returns 403 for both non-members and non-existent groups.
 * This prevents group ID enumeration by unauthenticated or non-member users.
 */
export const getMembers = async (groupId) => {
  return membershipRepository.findMembersByGroup({ groupId });
};


/**
 * Add a user to a group.
 *
 * Business rules enforced here:
 *  - Target user must exist.
 *  - role === 'owner' is blocked in V1 — valid shape, not valid policy.
 *  - Target must not already be a member.
 */
export const addMember = async (groupId, { userId, role }) => {
  const group = await groupRepository.findGroupById(groupId);
  if (!group) throw new NotFoundError('Group not found.');

  const targetUser = await userRepository.findUserById(userId);
  if (!targetUser) throw new NotFoundError('User not found.');

  // 'owner' is syntactically valid but ownership transfer is not implemented in V1.
  // The validator accepts it; policy is enforced here.
  if (role === ROLES.OWNER) {
    throw new NotImplementedError('Ownership transfer is not supported in Version 1.');
  }

  const existing = await membershipRepository.findMembership(userId, groupId);
  if (existing) throw new ConflictError('User is already a member of this group.');

  return membershipRepository.createMembership(null, { groupId, userId, role });
};

/**
 * Update the role of a group member.
 *
 * Why the SELECT cannot be eliminated here:
 * We need the target's *current* role before updating to enforce two distinct
 * rules with different errors — "member not found" (404) vs "cannot demote owner"
 * (403). An UPDATE...RETURNING would return null for both cases, making it
 * impossible to give the caller a meaningful error. The SELECT is load-bearing.
 */
export const updateMemberRole = async (requesterId, groupId, targetUserId, { role }) => {
  if (String(requesterId) === String(targetUserId)) {
    throw new ForbiddenError('Cannot update your own role.');
  }

  const targetMembership = await membershipRepository.findMembership(targetUserId, groupId);
  if (!targetMembership) throw new NotFoundError('Member not found.');

  if (targetMembership.role === ROLES.OWNER) {
    throw new ForbiddenError('Cannot demote the group owner.');
  }

  if (role === ROLES.OWNER) {
    throw new NotImplementedError('Ownership transfer is not supported in Version 1.');
  }

  return membershipRepository.updateMemberRole(groupId, targetUserId, role);
};

/**
 * Remove a member from a group.
 *
 * Why the SELECT cannot be eliminated here:
 * Same reasoning as updateMemberRole — we need the current role to distinguish
 * "member not found" (404) from "target is the owner" (403). Collapsing these
 * into a single DELETE...WHERE role != 'owner' RETURNING would produce null
 * for both cases, losing the ability to return a meaningful error.
 *
 * [FUTURE EXTENSION — Balance Engine]:
 * When the Balance Engine is implemented, uncomment the following line:
 *   await balanceService.assertZeroBalance(groupId, targetUserId);
 * No service redesign required — this is the exact insertion point.
 */
export const removeMember = async (requesterId, groupId, targetUserId) => {
  const targetMembership = await membershipRepository.findMembership(targetUserId, groupId);
  if (!targetMembership) throw new NotFoundError('Member not found.');

  if (targetMembership.role === ROLES.OWNER) {
    throw new ForbiddenError('The group owner cannot be removed.');
  }

  // Balance guard (Option C): a member with an outstanding balance cannot be
  // removed. Once kicked out they lose group access and have no way to settle.
  // Rule: netBalance must be exactly 0 before removal is permitted.
  const balances = await balanceService.computeBalances(groupId);
  const memberBalance = balances.find(b => Number(b.userId) === Number(targetUserId));

  if (memberBalance && memberBalance.netBalance !== 0) {
    const targetUser = await userRepository.findUserById(targetUserId);
    const absAmount = Math.abs(memberBalance.netBalance);
    const formatted = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(absAmount / 100);

    const direction = memberBalance.netBalance > 0
      ? `is owed ${formatted} by the group`
      : `owes the group ${formatted}`;

    throw new ConflictError(
      `Cannot remove ${targetUser.name}: they ${direction}. ` +
      'All balances must be settled before a member can be removed.'
    );
  }

  await membershipRepository.deleteMembership(groupId, targetUserId);
  return { message: 'Member removed.' };
};
