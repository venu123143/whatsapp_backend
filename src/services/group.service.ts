import { v4 as uuidv4 } from "uuid";
import { HTTP_STATUS, LIMITS } from "../constants/index.js";
import MessageModel from "../models/MessageModel.js";
import { groupRepository } from "../repositories/group.repository.js";
import type { IGroupDocument, LegacyMessageDocument, UpdateGroupDto } from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { assertValidObjectId } from "../utils/MongoUtility.js";
import { mediaService } from "./media.service.js";

const isAdminOfGroup = (group: IGroupDocument, userId: string): boolean =>
  group.admins.some((id) => id.toString() === userId) ||
  group.createdBy.toString() === userId;

const isMemberOfGroup = (group: IGroupDocument, userId: string): boolean =>
  group.users.some((id) => id.toString() === userId) || isAdminOfGroup(group, userId);

const requireGroupAdmin = async (groupId: string, actorId: string): Promise<IGroupDocument> => {
  const validGroupId = assertValidObjectId(groupId, "group ID");
  const group = await groupRepository.findById(validGroupId);
  if (!group) {
    throw new FancyError("Group not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
  }
  if (!isAdminOfGroup(group, actorId)) {
    throw new FancyError("Only group admins can perform this action", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
  }
  return group;
};

export const groupService = {
  createGroup: async (
    actorId: string,
    payload: { name: string; users: string[]; description?: string; status?: string },
    files?: Express.Multer.File[]
  ): Promise<IGroupDocument> => {
    const uniqueUsers = Array.from(new Set([...payload.users.map(String), actorId]));
    if (uniqueUsers.length > LIMITS.MAX_GROUP_MEMBERS) {
      await mediaService.cleanupUploadedFiles(files);
      throw new FancyError(
        `Number of users exceeds the limit of ${LIMITS.MAX_GROUP_MEMBERS}`,
        HTTP_STATUS.BAD_REQUEST,
        "VALIDATION_ERROR"
      );
    }

    const profile = (await mediaService.uploadSingleImageToCloudinary(files)) ?? "";
    const created = await groupRepository.create({
      name: payload.name.trim(),
      socket_id: uuidv4(),
      users: uniqueUsers,
      admins: [actorId],
      createdBy: actorId,
      profile,
      description: payload.description,
      status: payload.status,
    });

    const populated = await groupRepository.findByIdPopulated(created._id);
    return populated ?? created;
  },

  getUserGroups: (userId: string): Promise<IGroupDocument[]> =>
    groupRepository.findAllForUser(userId),

  getGroupById: async (groupId: string, actorId: string): Promise<IGroupDocument> => {
    const validGroupId = assertValidObjectId(groupId, "group ID");
    const group = await groupRepository.findByIdPopulated(validGroupId);
    if (!group) {
      throw new FancyError("Group not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    }
    if (!isMemberOfGroup(group, actorId)) {
      throw new FancyError("You are not a member of this group", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }
    return group;
  },

  updateGroup: async (
    groupId: string,
    actorId: string,
    dto: UpdateGroupDto,
    files?: Express.Multer.File[]
  ): Promise<IGroupDocument> => {
    try {
      await requireGroupAdmin(groupId, actorId);
    } catch (error) {
      await mediaService.cleanupUploadedFiles(files);
      throw error;
    }

    const uploadedProfile = await mediaService.uploadSingleImageToCloudinary(files);
    const updated = await groupRepository.updateById(groupId, {
      ...dto,
      profile: uploadedProfile ?? dto.profile,
    });

    if (!updated) {
      throw new FancyError("Group not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    }
    return updated;
  },

  deleteGroup: async (groupId: string, actorId: string): Promise<void> => {
    await requireGroupAdmin(groupId, actorId);
    await groupRepository.deleteById(groupId);
  },

  addMember: async (
    groupId: string,
    actorId: string,
    targetUserId: string
  ): Promise<IGroupDocument> => {
    const group = await requireGroupAdmin(groupId, actorId);
    const validTarget = assertValidObjectId(targetUserId, "user ID");

    if (group.users.length >= LIMITS.MAX_GROUP_MEMBERS) {
      throw new FancyError(
        `Group reached the maximum limit of ${LIMITS.MAX_GROUP_MEMBERS} members`,
        HTTP_STATUS.BAD_REQUEST,
        "VALIDATION_ERROR"
      );
    }

    const updated = await groupRepository.addMember(groupId, validTarget);
    if (!updated) throw new FancyError("Group not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    return updated;
  },

  addAdmin: async (
    groupId: string,
    actorId: string,
    targetUserId: string
  ): Promise<IGroupDocument> => {
    await requireGroupAdmin(groupId, actorId);
    const validTarget = assertValidObjectId(targetUserId, "user ID");
    const updated = await groupRepository.addAdmin(groupId, validTarget);
    if (!updated) throw new FancyError("Group not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    return updated;
  },

  removeAdmin: async (
    groupId: string,
    actorId: string,
    targetUserId: string
  ): Promise<IGroupDocument> => {
    await requireGroupAdmin(groupId, actorId);
    const validTarget = assertValidObjectId(targetUserId, "user ID");
    const updated = await groupRepository.removeAdmin(groupId, validTarget);
    if (!updated) throw new FancyError("Group not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    return updated;
  },

  leaveOrRemoveMember: async (
    groupId: string,
    actorId: string,
    targetUserId: string
  ): Promise<IGroupDocument> => {
    const validGroupId = assertValidObjectId(groupId, "group ID");
    const validTarget = assertValidObjectId(targetUserId, "user ID");
    const group = await groupRepository.findById(validGroupId);
    if (!group) {
      throw new FancyError("Group not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    }

    if (actorId !== validTarget && !isAdminOfGroup(group, actorId)) {
      throw new FancyError("Only group admins can remove other members", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }

    const updated = await groupRepository.removeMember(validGroupId, validTarget);
    if (!updated) throw new FancyError("Group not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    return updated;
  },

  exportGroupBackup: async (
    groupId: string,
    actorId: string
  ): Promise<Array<Partial<LegacyMessageDocument>>> => {
    await groupService.getGroupById(groupId, actorId);
    const messages = await MessageModel.find({ receiverId: groupId })
      .sort({ createdAt: 1 })
      .lean<LegacyMessageDocument[]>()
      .exec();

    return messages.map((message) => ({
      message: message.message,
      msgType: message.msgType,
      seen: message.seen,
      senderId: message.senderId,
      receiverId: message.receiverId,
      createdAt: message.createdAt,
      updatedAt: message.updatedAt,
    }));
  },
};
