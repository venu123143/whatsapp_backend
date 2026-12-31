import { Types } from "mongoose";
import { HTTP_STATUS, LIMITS } from "../constants/index.js";
import ChatModel from "../models/ChatModel.js";
import { chatRepository } from "../repositories/chat.repository.js";
import { connectionRepository } from "../repositories/connection.repository.js";
import { userRepository } from "../repositories/user.repository.js";
import type {
  AggregatedConnection,
  ChatNamespace,
  IConnectionDocument,
  IUserDocument,
  SerializedChatMessage,
} from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { assertValidObjectId, toObjectId } from "../utils/MongoUtility.js";

let chat_namespace_ref: ChatNamespace | null = null;

export const setGroupRoomChatNamespace = (namespace: ChatNamespace): void => {
  chat_namespace_ref = namespace;
};

const getActorLabel = (actor: IUserDocument): string => actor.name?.trim() || actor.mobile;

const isGroupAdmin = (connection: IConnectionDocument, userId: string): boolean =>
  connection.admins.length > 0
    ? connection.admins.some((id) => id.toString() === userId)
    : connection.createdBy?.toString() === userId;

const isGroupMember = (connection: IConnectionDocument, userId: string): boolean =>
  connection.users.some((id) => id.toString() === userId);

const requireGroupConnection = async (roomId: string): Promise<IConnectionDocument> => {
  const connection = await connectionRepository.findByRoomId(roomId);
  if (!connection || connection.conn_type !== "group") {
    throw new FancyError("Group chat not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
  }
  return connection;
};

const requireGroupMember = async (roomId: string, actorId: string): Promise<IConnectionDocument> => {
  const connection = await requireGroupConnection(roomId);
  if (!isGroupMember(connection, actorId)) {
    throw new FancyError("You are not a member of this group", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
  }
  return connection;
};

const requireGroupAdmin = async (roomId: string, actorId: string): Promise<IConnectionDocument> => {
  const connection = await requireGroupMember(roomId, actorId);
  if (!isGroupAdmin(connection, actorId)) {
    throw new FancyError("Only group admins can perform this action", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
  }
  return connection;
};

const createSystemNotification = async (roomId: string, actor: IUserDocument, text: string): Promise<SerializedChatMessage | undefined> => {
  const roomOid = Types.ObjectId.isValid(roomId) ? toObjectId(roomId) : null;
  if (!roomOid) return undefined;

  const created = await chatRepository.create({
    room_id: roomOid,
    message: text,
    date: new Date().toISOString(),
    msgType: "notification",
    conn_type: "group",
    seen: true,
    status: "read",
    sender: {
      id: actor._id.toString(),
      name: actor.name,
      mobile: actor.mobile,
      profile: actor.profile,
    },
  });

  await connectionRepository.updateLastMessage(roomId, created._id);

  const raw = created.toJSON() as unknown as Record<string, unknown>;
  const serialized: SerializedChatMessage = {
    ...(raw as unknown as Omit<SerializedChatMessage, "_id" | "room_id" | "isMyMsg" | "send">),
    _id: created._id.toString(),
    room_id: roomId,
    send: true,
    isMyMsg: false,
  };

  chat_namespace_ref?.to(roomId).emit("recieve_message", serialized);
  return serialized;
};

const broadcastGroupUpdated = async (roomId: string, actorId: Types.ObjectId, notification?: SerializedChatMessage): Promise<AggregatedConnection | null> => {
  const aggregated = await connectionRepository.getAggregatedGroupByRoomId(roomId, actorId);
  if (chat_namespace_ref) {
    chat_namespace_ref.to(roomId).emit("group_updated", {
      room_id: roomId,
      connection: aggregated,
      notification,
    });
  }
  return aggregated;
};

export const groupRoomService = {
  updateGroupInfo: async (roomId: string, actor: IUserDocument, patch: { conn_name?: string; about?: string; profile?: string }): Promise<AggregatedConnection | null> => {
    const actorId = actor._id.toString();
    const existing = await requireGroupAdmin(roomId, actorId);

    const updated = await connectionRepository.updateGroupByRoomId(roomId, patch);
    if (!updated) {
      throw new FancyError("Group chat not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    }

    const actorLabel = getActorLabel(actor);
    const changes: string[] = [];
    if (patch.conn_name !== undefined && patch.conn_name !== existing.conn_name) {
      changes.push(`${actorLabel} changed the group name to "${patch.conn_name}"`);
    }
    if (patch.about !== undefined && patch.about !== existing.about) {
      changes.push(`${actorLabel} updated the group description`);
    }
    if (patch.profile !== undefined && patch.profile !== existing.profile) {
      changes.push(`${actorLabel} updated the group icon`);
    }

    const notification = changes.length > 0
      ? await createSystemNotification(roomId, actor, changes[0])
      : undefined;

    return broadcastGroupUpdated(roomId, actor._id, notification);
  },

  addMembers: async (roomId: string, actor: IUserDocument, userIds: string[]): Promise<AggregatedConnection | null> => {
    const actorId = actor._id.toString();
    const existing = await requireGroupAdmin(roomId, actorId);

    const existingSet = new Set(existing.users.map((id) => id.toString()));
    const newIds = Array.from(new Set(userIds.map((id) => assertValidObjectId(id, "user ID")).filter((id) => !existingSet.has(id))));
    if (newIds.length === 0) {
      return connectionRepository.getAggregatedGroupByRoomId(roomId, actor._id);
    }

    if (existing.users.length + newIds.length > LIMITS.MAX_GROUP_MEMBERS) {
      throw new FancyError(`Group cannot exceed ${LIMITS.MAX_GROUP_MEMBERS} members`, HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
    }

    const newObjectIds = newIds.map((id) => toObjectId(id));
    await connectionRepository.addMembersToGroup(roomId, newObjectIds);

    const addedUsers = await Promise.all(newIds.map((id) => userRepository.findLeanById(id)));
    const names = addedUsers.filter(Boolean).map((u) => u!.name?.trim() || u!.mobile);
    const label = names.length > 0 ? names.join(", ") : `${newIds.length} member(s)`;
    const notification = await createSystemNotification(roomId, actor, `${getActorLabel(actor)} added ${label}`);

    const aggregated = await broadcastGroupUpdated(roomId, actor._id, notification);

    if (chat_namespace_ref && aggregated) {
      for (const memberId of newIds) {
        chat_namespace_ref.in(memberId).socketsJoin(roomId);
        chat_namespace_ref.to(memberId).emit("new_connection", aggregated);
      }
    }

    return aggregated;
  },

  removeMember: async (roomId: string, actor: IUserDocument, targetUserId: string): Promise<AggregatedConnection | null> => {
    const actorId = actor._id.toString();
    const validTargetId = assertValidObjectId(targetUserId, "user ID");
    const existing = await requireGroupMember(roomId, actorId);

    if (actorId !== validTargetId && !isGroupAdmin(existing, actorId)) {
      throw new FancyError("Only group admins can remove other members", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }
    if (!isGroupMember(existing, validTargetId)) {
      throw new FancyError("User is not a member of this group", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    }

    const remainingMembers = existing.users.map((id) => id.toString()).filter((id) => id !== validTargetId);
    const remainingAdmins = existing.admins.map((id) => id.toString()).filter((id) => id !== validTargetId);
    const promoteNextAdmin = remainingAdmins.length === 0 && remainingMembers.length > 0
      ? toObjectId(remainingMembers[0])
      : undefined;

    await connectionRepository.removeMemberFromGroup(roomId, toObjectId(validTargetId), promoteNextAdmin);

    const targetUser = actorId === validTargetId ? actor : await userRepository.findLeanById(validTargetId);
    const messageText = actorId === validTargetId
      ? `${getActorLabel(actor)} left`
      : `${getActorLabel(actor)} removed ${targetUser?.name?.trim() || targetUser?.mobile || "a member"}`;

    const notification = await createSystemNotification(roomId, actor, messageText);

    if (chat_namespace_ref) {
      chat_namespace_ref.to(validTargetId).emit("group_deleted", { room_id: roomId });
      chat_namespace_ref.in(validTargetId).socketsLeave(roomId);
    }

    return broadcastGroupUpdated(roomId, actor._id, notification);
  },

  promoteAdmin: async (roomId: string, actor: IUserDocument, targetUserId: string): Promise<AggregatedConnection | null> => {
    const actorId = actor._id.toString();
    const validTargetId = assertValidObjectId(targetUserId, "user ID");
    const existing = await requireGroupAdmin(roomId, actorId);

    if (!isGroupMember(existing, validTargetId)) {
      throw new FancyError("User must be a group member first", HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
    }
    if (existing.admins.some((id) => id.toString() === validTargetId)) {
      return connectionRepository.getAggregatedGroupByRoomId(roomId, actor._id);
    }

    await connectionRepository.addAdminToGroup(roomId, toObjectId(validTargetId));
    const targetUser = await userRepository.findLeanById(validTargetId);
    const notification = await createSystemNotification(
      roomId,
      actor,
      `${getActorLabel(actor)} made ${targetUser?.name?.trim() || targetUser?.mobile || "a member"} an admin`
    );

    return broadcastGroupUpdated(roomId, actor._id, notification);
  },

  demoteAdmin: async (roomId: string, actor: IUserDocument, targetUserId: string): Promise<AggregatedConnection | null> => {
    const actorId = actor._id.toString();
    const validTargetId = assertValidObjectId(targetUserId, "user ID");
    const existing = await requireGroupAdmin(roomId, actorId);

    if (!existing.admins.some((id) => id.toString() === validTargetId)) {
      return connectionRepository.getAggregatedGroupByRoomId(roomId, actor._id);
    }
    if (existing.admins.length <= 1 && existing.users.length > 1) {
      throw new FancyError("Promote another member before removing the last admin", HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
    }

    await connectionRepository.removeAdminFromGroup(roomId, toObjectId(validTargetId));
    const targetUser = await userRepository.findLeanById(validTargetId);
    const notification = await createSystemNotification(
      roomId,
      actor,
      `${getActorLabel(actor)} dismissed ${targetUser?.name?.trim() || targetUser?.mobile || "a member"} as admin`
    );

    return broadcastGroupUpdated(roomId, actor._id, notification);
  },

  deleteGroup: async (roomId: string, actor: IUserDocument): Promise<void> => {
    await requireGroupAdmin(roomId, actor._id.toString());
    await connectionRepository.deleteGroupByRoomId(roomId);
    if (chat_namespace_ref) {
      chat_namespace_ref.to(roomId).emit("group_deleted", { room_id: roomId });
      chat_namespace_ref.in(roomId).socketsLeave(roomId);
    }
  },

  exportGroupMessages: async (roomId: string, actor: IUserDocument): Promise<Array<Record<string, unknown>>> => {
    await requireGroupMember(roomId, actor._id.toString());
    const roomOid = Types.ObjectId.isValid(roomId) ? toObjectId(roomId) : null;
    if (!roomOid) return [];

    const messages = await ChatModel.find({
      room_id: roomOid,
      deletedFor: { $ne: actor._id.toString() },
    })
      .select("-deletedFor")
      .sort({ _id: 1 })
      .lean()
      .exec();

    return messages as unknown as Array<Record<string, unknown>>;
  },
};
