/**
 * Group Controller
 *
 * HTTP responsibilities only. Zero business logic.
 * Extracts inputs from req, calls the service, returns the HTTP response.
 *
 * req.membershipRole is set by authorize middleware and forwarded to service
 * methods that need the caller's role without a second DB roundtrip.
 */
import * as groupService from '../services/group.service.js';

export const createGroup = async (req, res, next) => {
  try {
    const result = await groupService.createGroup(req.user.id, req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
};

export const getGroups = async (req, res, next) => {
  try {
    const groups = await groupService.getGroupsForUser(req.user.id);
    res.status(200).json({ groups });
  } catch (err) {
    next(err);
  }
};

export const getGroup = async (req, res, next) => {
  try {
    const group = await groupService.getGroupById(req.params.groupId);
    res.status(200).json({ group });
  } catch (err) {
    next(err);
  }
};

export const updateGroup = async (req, res, next) => {
  try {
    const group = await groupService.updateGroup(req.params.groupId, req.body);
    res.status(200).json({ group });
  } catch (err) {
    next(err);
  }
};

export const getMembers = async (req, res, next) => {
  try {
    const members = await groupService.getMembers(req.params.groupId);
    res.status(200).json({ members });
  } catch (err) {
    next(err);
  }
};

export const addMember = async (req, res, next) => {
  try {
    const membership = await groupService.addMember(req.params.groupId, req.body);
    res.status(201).json({ membership });
  } catch (err) {
    next(err);
  }
};

export const updateMemberRole = async (req, res, next) => {
  try {
    const membership = await groupService.updateMemberRole(
      req.user.id,
      req.params.groupId,
      req.params.userId,
      req.body
    );
    res.status(200).json({ membership });
  } catch (err) {
    next(err);
  }
};

export const removeMember = async (req, res, next) => {
  try {
    const result = await groupService.removeMember(
      req.user.id,
      req.params.groupId,
      req.params.userId
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};
