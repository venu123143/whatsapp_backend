import { Types } from "mongoose";
import { HTTP_STATUS, LIMITS } from "../constants/index.js";
import { chatRepository } from "../repositories/chat.repository.js";
import {
  connectionRepository,
  formatChatCursor,
  parseChatCursor,
} from "../repositories/connection.repository.js";
import { userRepository } from "../repositories/user.repository.js";
import type {
  AggregatedConnection,
  ChatsPageQuery,
  ChatsPageResult,
  ClientMessagePayload,
  ConnectionType,
  CreateConnectionInfo,
  DeleteMessagePayload,
  EditMessagePayload,
  IChatMessage,
  IChatMessageDocument,
  IConnectionDocument,
  IUserDocument,
  MessageReaction,
  RoomMessagesPageResult,
  RoomMessagesQuery,
  SerializedChatMessage,
} from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { assertValidObjectId, toObjectId, tryToObjectId } from "../utils/MongoUtility.js";
import { mediaService } from "./media.service.js";
import { presenceService } from "./presence.service.js";

const serializeLeanMessage = (doc: Omit<IChatMessage, "deletedFor">, currentUserId: string, clientTempId?: string): SerializedChatMessage => ({
  ...(doc as unknown as Omit<SerializedChatMessage, "_id" | "room_id" | "isMyMsg" | "send">),
  _id: doc._id.toString(),
  room_id: doc.room_id.toString(),
  deletedFor: [],
  clientTempId,
  send: true,
  isMyMsg: doc.sender.id === currentUserId,
});

const serializeMessage = (doc: IChatMessageDocument, currentUserId: string, clientTempId?: string): SerializedChatMessage => {
  const raw = doc.toJSON() as unknown as Record<string, unknown>;
  const id = doc._id.toString();
  const roomId = doc.room_id.toString();

  return {
    ...(raw as unknown as Omit<SerializedChatMessage, "_id" | "room_id" | "isMyMsg" | "send">),
    _id: id,
    room_id: roomId,
    clientTempId,
    send: true,
    isMyMsg: doc.sender.id === currentUserId,
  };
};

const hydratePresenceForConnections = async (connections: AggregatedConnection[], selfId: string): Promise<AggregatedConnection[]> => {
  const peerIds: string[] = [];
  for (const conn of connections) {
    if (conn.conn_type !== "onetoone") continue;
    const other = conn.users.find((u) => String(u._id) !== selfId);
    if (other) peerIds.push(String(other._id));
  }
  if (peerIds.length === 0) return connections;

  const onlineMap = await presenceService.getUsersOnlineMap(peerIds);
  return connections.map((conn) => {
    if (conn.conn_type !== "onetoone") return conn;
    const other = conn.users.find((u) => String(u._id) !== selfId);
    if (!other) return conn;
    const isOnline = onlineMap.get(String(other._id)) ?? false;
    return {
      ...conn,
      online_status: isOnline,
      lastSeen: isOnline ? null : conn.lastSeen ?? null,
    };
  });
};

export const chatService = {
  getUserConnectionsSummaryPage: async (currentUserId: Types.ObjectId, query: ChatsPageQuery = {}): Promise<ChatsPageResult> => {
    const limit = Math.min(query.limit && query.limit > 0 ? query.limit : 20, LIMITS.MAX_CONNECTIONS_RETURNED);
    const parsedCursor = parseChatCursor(query.cursor);

    const rows = await connectionRepository.aggregateUserConnectionsSummary(currentUserId, {
      cursor: parsedCursor,
      limit,
    });
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const hydrated = await hydratePresenceForConnections(sliced, currentUserId.toString());
    const lastItem = sliced[sliced.length - 1];

    return {
      connections: hydrated,
      nextCursor: hasMore && lastItem ? formatChatCursor(lastItem) : null,
      hasMore,
    };
  },

  getUserConnectionsAndMessages: async (currentUserId: Types.ObjectId): Promise<AggregatedConnection[]> => {
    const page = await chatService.getUserConnectionsSummaryPage(currentUserId, {
      limit: LIMITS.MAX_CONNECTIONS_RETURNED,
    });
    return page.connections;
  },

  getRoomMessagesPage: async (query: RoomMessagesQuery, currentUserId: string): Promise<RoomMessagesPageResult> => {
    const validRoomId = assertValidObjectId(query.room_id, "room ID");
    const roomObjectId = toObjectId(validRoomId);
    const currentUserObjectId = toObjectId(currentUserId);
    const limit = Math.min(query.limit && query.limit > 0 ? query.limit : LIMITS.DEFAULT_MESSAGES_PER_ROOM, LIMITS.MAX_LIMIT);
    const cursorId = query.cursor ? tryToObjectId(query.cursor) ?? undefined : undefined;

    const result = await connectionRepository.getRoomMessagesWithMembership(
      validRoomId,
      roomObjectId,
      currentUserObjectId,
      currentUserId,
      limit,
      { cursorId, beforeIso: cursorId ? undefined : query.before }
    );
    if (!result.exists) {
      throw new FancyError("Chat not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    }
    if (!result.isMember) {
      throw new FancyError("You are not a participant in this chat", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }

    const hasMore = result.messages.length > limit;
    const sliced = hasMore ? result.messages.slice(0, limit) : result.messages;
    const ordered = sliced.reverse().map((doc) => serializeLeanMessage(doc, currentUserId));
    const oldest = ordered[0];

    return {
      messages: ordered,
      nextCursor: hasMore && oldest ? oldest._id : null,
      hasMore,
    };
  },

  createConnection: async (actor: IUserDocument, userIds: string[], connType: ConnectionType, info?: CreateConnectionInfo | null): Promise<{ connection?: IConnectionDocument; error?: string; participantIds: string[] }> => {
    const actorId = actor._id;
    const uniquePeerIds = Array.from(new Set(userIds.map(String).filter((id) => id && id !== actorId.toString())));

    if (connType === "onetoone") {
      if (uniquePeerIds.length === 0) {
        return { error: "Please select a valid user", participantIds: [] };
      }
      const peerId = assertValidObjectId(uniquePeerIds[0], "user ID");
      const peer = await userRepository.findById(peerId);
      if (!peer) {
        return { error: "No user exists", participantIds: [] };
      }

      const existing = await connectionRepository.findOneToOneBetween(peer._id, actorId);
      if (existing) {
        return { error: "Connection already exists", participantIds: [] };
      }

      const connection = await connectionRepository.create({
        room_id: new Types.ObjectId().toString(),
        conn_type: "onetoone",
        users: [peer._id, actorId],
        admins: [actorId],
        createdBy: actorId,
      });

      return { connection, participantIds: [peer._id.toString()] };
    }

    if (uniquePeerIds.length === 0) {
      return { error: "Select at least one user to create a group", participantIds: [] };
    }

    const peerObjectIds = uniquePeerIds.map((id) => toObjectId(id));
    const connection = await connectionRepository.create({
      room_id: new Types.ObjectId().toString(),
      conn_type: "group",
      users: [...peerObjectIds, actorId],
      admins: [actorId],
      conn_name: info?.conn_name?.trim() || "New Group",
      about: info?.about?.trim() || "",
      profile: info?.profile || "",
      createdBy: actorId,
    });

    return { connection, participantIds: uniquePeerIds };
  },

  sendMessage: async (actor: IUserDocument, payload: ClientMessagePayload): Promise<{
    senderAck: SerializedChatMessage;
    peerBroadcast: SerializedChatMessage;
    delivered: boolean;
  }> => {
    const actorId = actor._id.toString();
    const roomObjectId = toObjectId(payload.room_id);
    const connection = await connectionRepository.findByRoomId(payload.room_id);

    let delivered = false;
    if (connection && payload.conn_type === "onetoone") {
      const otherMember = connection.users.find((id) => id.toString() !== actorId);
      if (otherMember) {
        delivered = await presenceService.isUserOnline(otherMember.toString());
      }
    }

    const created = await chatRepository.create({
      room_id: roomObjectId,
      message: payload.message,
      date: payload.date || new Date().toISOString(),
      msgType: payload.msgType,
      conn_type: payload.conn_type,
      file: payload.file ?? null,
      seen: false,
      status: delivered ? "delivered" : "sent",
      deliveredAt: delivered ? new Date() : null,
      forwarded: Boolean(payload.forwarded),
      replyFor: payload.replyFor ?? null,
      sender: {
        id: actorId,
        name: actor.name,
        mobile: actor.mobile,
        profile: actor.profile,
      },
    });

    await connectionRepository.updateLastMessage(payload.room_id, created._id);

    return {
      senderAck: serializeMessage(created, actorId, payload.clientTempId),
      peerBroadcast: {
        ...serializeMessage(created, actorId),
        isMyMsg: false,
      },
      delivered,
    };
  },

  editMessage: async (actor: IUserDocument, payload: EditMessagePayload): Promise<{
    senderAck: SerializedChatMessage;
    peerBroadcast: SerializedChatMessage;
  } | null> => {
    const actorId = actor._id.toString();
    const existing = await chatRepository.findById(assertValidObjectId(payload._id, "message ID"));
    if (!existing) return null;
    if (existing.sender.id !== actorId || existing.isDeleted) return null;

    const updated = await chatRepository.editById(existing._id, payload.message.trim());
    if (!updated) return null;

    return {
      senderAck: serializeMessage(updated, actorId),
      peerBroadcast: {
        ...serializeMessage(updated, actorId),
        isMyMsg: false,
      },
    };
  },

  deleteMessage: async (actor: IUserDocument, payload: DeleteMessagePayload): Promise<{
    senderAck: SerializedChatMessage;
    peerBroadcast: SerializedChatMessage | null;
  } | null> => {
    const actorId = actor._id.toString();
    const existing = await chatRepository.findById(assertValidObjectId(payload._id, "message ID"));
    if (!existing) return null;

    if (payload.deleteFor === "me") {
      const updated = await chatRepository.deleteForUser(existing._id, actorId);
      if (!updated) return null;
      return { senderAck: serializeMessage(updated, actorId), peerBroadcast: null };
    }

    if (existing.sender.id !== actorId) return null;

    const fileUrlToDelete = existing.file;
    const deleted = await chatRepository.softDeleteForEveryone(existing._id);
    if (!deleted) return null;

    if (fileUrlToDelete) {
      await mediaService.deleteByUrl(fileUrlToDelete);
    }

    return {
      senderAck: serializeMessage(deleted, actorId),
      peerBroadcast: {
        ...serializeMessage(deleted, actorId),
        isMyMsg: false,
      },
    };
  },

  markDelivered: async (roomId: string, messageIds: string[]): Promise<{ deliveredAt: string; validIds: string[] }> => {
    const roomObjectId = tryToObjectId(roomId);
    const objectIds = messageIds
      .map((id) => tryToObjectId(id))
      .filter((id): id is Types.ObjectId => id !== null);

    const deliveredAt = new Date();
    if (roomObjectId && objectIds.length > 0) {
      await chatRepository.markMessagesDelivered(roomObjectId, objectIds, deliveredAt);
    }

    return {
      deliveredAt: deliveredAt.toISOString(),
      validIds: objectIds.map((id) => id.toString()),
    };
  },

  markSeen: async (roomId: string, viewerId: string, messageIds?: string[]): Promise<{ updatedIds: string[]; seenAt: string }> => {
    const roomObjectId = tryToObjectId(roomId);
    const seenAt = new Date();
    if (!roomObjectId) {
      return { updatedIds: [], seenAt: seenAt.toISOString() };
    }

    const filterIds =
      messageIds && messageIds.length > 0
        ? messageIds.map((id) => tryToObjectId(id)).filter((id): id is Types.ObjectId => id !== null)
        : null;

    const updatedIds = await chatRepository.markMessagesSeen(roomObjectId, viewerId, filterIds, seenAt);

    return { updatedIds, seenAt: seenAt.toISOString() };
  },

  reactToMessage: async (messageId: string, userId: string, emoji: string | null): Promise<MessageReaction[] | null> => {
    const validId = assertValidObjectId(messageId, "message ID");
    return chatRepository.setReaction(validId, userId, emoji);
  },

  getUserRoomIds: (userId: Types.ObjectId): Promise<string[]> =>
    connectionRepository.findRoomIdsForUser(userId),
};
