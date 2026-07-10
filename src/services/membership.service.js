/**
 * Membership Service
 * Contains business logic related to group memberships.
 */
import * as membershipRepository from '../repositories/membership.repository.js';

export const getUserRoleInGroup = async (userId, groupId) => {
  const membership = await membershipRepository.findMembership(userId, groupId);
  return membership ? membership.role : null;
};
