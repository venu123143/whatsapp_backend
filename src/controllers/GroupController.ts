import type { Request, Response } from "express";
import { HTTP_STATUS } from "../constants/index.js";
import { groupRoomService } from "../services/groupRoom.service.js";
import { groupService } from "../services/group.service.js";
import type { UpdateGroupDto } from "../types/index.js";
import FancyError from "../utils/FancyError.js";

const requireUserId = (req: Request): string => {
  if (!req.user) {
    throw new FancyError("Not authorized", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_MISSING");
  }
  return req.user._id.toString();
};

const parseUsersArray = (raw: unknown): string[] => {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      throw new FancyError("Invalid users list JSON", HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
    }
  }
  return [];
};

export const createGroup = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name) {
    throw new FancyError("Group name is required", HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
  }

  const users = parseUsersArray(req.body?.users);
  const files = req.files as Express.Multer.File[] | undefined;

  const group = await groupService.createGroup(
    actorId,
    {
      name,
      users,
      description: req.body?.description as string | undefined,
      status: req.body?.status as string | undefined,
    },
    files
  );
  res.status(HTTP_STATUS.CREATED).json(group);
};

export const getGroups = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const groups = await groupService.getUserGroups(actorId);
  res.status(HTTP_STATUS.OK).json(groups);
};

export const getGroupById = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const group = await groupService.getGroupById(String(req.params.groupId), actorId);
  res.status(HTTP_STATUS.OK).json(group);
};

export const updateGroup = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const files = req.files as Express.Multer.File[] | undefined;
  const dto: UpdateGroupDto = {
    name: req.body?.name as string | undefined,
    status: req.body?.status as string | undefined,
    description: req.body?.description as string | undefined,
    profile: req.body?.profile as string | undefined,
  };
  const updated = await groupService.updateGroup(String(req.params.groupId), actorId, dto, files);
  res.status(HTTP_STATUS.OK).json(updated);
};

export const deleteGroup = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  await groupService.deleteGroup(String(req.params.groupId), actorId);
  res.status(HTTP_STATUS.NO_CONTENT).send();
};

export const addUserToGroup = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const updated = await groupService.addMember(String(req.params.groupId), actorId, String(req.body._id));
  res.status(HTTP_STATUS.OK).json(updated);
};

export const addAdminToGroup = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const updated = await groupService.addAdmin(String(req.params.groupId), actorId, String(req.body._id));
  res.status(HTTP_STATUS.OK).json(updated);
};

export const deleteUserFromAdmins = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const updated = await groupService.removeAdmin(String(req.params.groupId), actorId, String(req.body._id));
  res.status(HTTP_STATUS.OK).json(updated);
};

export const leaveUserFromGroup = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const targetUserId = req.body?._id ? String(req.body._id) : actorId;
  const updated = await groupService.leaveOrRemoveMember(String(req.params.groupId), actorId, targetUserId);
  res.status(HTTP_STATUS.OK).json(updated);
};

export const backupMessages = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const groupId = String(req.params.groupId);
  const backup = await groupService.exportGroupBackup(groupId, actorId);
  res.setHeader("Content-Disposition", `attachment; filename="backup_group_${groupId}_${Date.now()}.json"`);
  res.status(HTTP_STATUS.OK).json({ success: true, count: backup.length, data: backup });
};

/* ---------- Unified Group Room APIs (backed by `connections`) ---------- */

const requireActor = (req: Request) => {
  if (!req.user) {
    throw new FancyError("Not authorized", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_MISSING");
  }
  return req.user;
};

export const updateGroupRoom = async (req: Request, res: Response): Promise<void> => {
  const actor = requireActor(req);
  const updated = await groupRoomService.updateGroupInfo(String(req.params.roomId), actor, {
    conn_name: req.body?.conn_name as string | undefined,
    about: req.body?.about as string | undefined,
    profile: req.body?.profile as string | undefined,
  });
  res.status(HTTP_STATUS.OK).json({ success: true, data: updated });
};

export const addGroupRoomMembers = async (req: Request, res: Response): Promise<void> => {
  const actor = requireActor(req);
  const updated = await groupRoomService.addMembers(String(req.params.roomId), actor, req.body.userIds as string[]);
  res.status(HTTP_STATUS.OK).json({ success: true, data: updated });
};

export const removeGroupRoomMember = async (req: Request, res: Response): Promise<void> => {
  const actor = requireActor(req);
  const updated = await groupRoomService.removeMember(String(req.params.roomId), actor, String(req.params.userId));
  res.status(HTTP_STATUS.OK).json({ success: true, data: updated });
};

export const promoteGroupRoomAdmin = async (req: Request, res: Response): Promise<void> => {
  const actor = requireActor(req);
  const updated = await groupRoomService.promoteAdmin(String(req.params.roomId), actor, String(req.body.userId));
  res.status(HTTP_STATUS.OK).json({ success: true, data: updated });
};

export const demoteGroupRoomAdmin = async (req: Request, res: Response): Promise<void> => {
  const actor = requireActor(req);
  const updated = await groupRoomService.demoteAdmin(String(req.params.roomId), actor, String(req.params.userId));
  res.status(HTTP_STATUS.OK).json({ success: true, data: updated });
};

export const leaveGroupRoom = async (req: Request, res: Response): Promise<void> => {
  const actor = requireActor(req);
  const updated = await groupRoomService.removeMember(String(req.params.roomId), actor, actor._id.toString());
  res.status(HTTP_STATUS.OK).json({ success: true, data: updated });
};

export const deleteGroupRoom = async (req: Request, res: Response): Promise<void> => {
  const actor = requireActor(req);
  await groupRoomService.deleteGroup(String(req.params.roomId), actor);
  res.status(HTTP_STATUS.OK).json({ success: true, message: "Group deleted" });
};

export const exportGroupRoom = async (req: Request, res: Response): Promise<void> => {
  const actor = requireActor(req);
  const roomId = String(req.params.roomId);
  const messages = await groupRoomService.exportGroupMessages(roomId, actor);
  res.setHeader("Content-Disposition", `attachment; filename="group_${roomId}_${Date.now()}.json"`);
  res.status(HTTP_STATUS.OK).json({ success: true, count: messages.length, data: messages });
};
