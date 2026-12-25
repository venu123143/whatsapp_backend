import { isRedisShuttingDown } from "../config/redis.js";
import { chatService } from "../services/chat.service.js";
import { presenceService } from "../services/presence.service.js";
import type {
  AuthenticatedSocket,
  ChatNamespace,
  ChatSocket,
  ClientMessagePayload,
  ConnectionType,
  CreateConnectionInfo,
  DeleteMessagePayload,
  EditMessagePayload,
  MessageDeliveredPayload,
  OnlineStatusQuery,
  OnlineStatusResult,
  ReactMessagePayload,
  RoomMessagesQuery,
  SocketAckResponse,
  TypingPayload,
  UpdateSeenItem,
} from "../types/index.js";
import { logger } from "../utils/logger.js";
import { on } from "./socketHandlers.js";

const SOCKET_AUTH_FAILED = "SOCKET_AUTH_FAILED";

const makeAuthError = (message: string): Error & { data: { code: string } } => {
  const err = new Error(message) as Error & { data: { code: string } };
  err.data = { code: SOCKET_AUTH_FAILED };
  return err;
};

export const authorizeUser = (socket: AuthenticatedSocket, next: (err?: Error) => void): void => {
  if (!socket.user) {
    next(makeAuthError("Not Authorized"));
    return;
  }

  const userIdRoom = socket.user._id.toString();
  const socketIdRoom = socket.user.socket_id;
  socket.join(userIdRoom);
  if (socketIdRoom) socket.join(socketIdRoom);
  next();
};

export const joinUserToOwnRoom = (socket: AuthenticatedSocket, next: (err?: Error) => void): void => {
  if (!socket.user) {
    next(makeAuthError("Not Authorized"));
    return;
  }

  socket.join(socket.user._id.toString());
  next();
};

export const registerChatHandlers = (namespace: ChatNamespace, socket: ChatSocket): void => {
  const user = socket.user;
  if (!user) {
    socket.disconnect(true);
    return;
  }

  const userId = user._id.toString();
  logger.info("chat", `User ${user.name || user.mobile} connected (${socket.id})`);

  void (async () => {
    const [{ becameOnline }, roomIds] = await Promise.all([
      presenceService.addConnection(userId, socket.id),
      chatService.getUserRoomIds(user._id),
    ]);

    if (roomIds.length > 0) {
      socket.join(roomIds);
      if (becameOnline) {
        socket.to(roomIds).emit("user_presence", {
          userId,
          online_status: true,
          lastSeen: null,
        });
      }
    }
  })();

  on(socket, "join_room", (rawRooms: unknown, callback?: unknown) => {
    const roomIds = Array.isArray(rawRooms)
      ? rawRooms.filter((r): r is string => typeof r === "string" && r.length > 0)
      : typeof rawRooms === "string" && rawRooms.length > 0
      ? [rawRooms]
      : [];

    if (roomIds.length > 0) {
      socket.join(roomIds);
    }
    if (typeof callback === "function") {
      (callback as (res: SocketAckResponse) => void)({ success: true, message: "Joined rooms" });
    }
  });

  on(socket, "get_all_messages", async (_input: unknown, callback?: unknown) => {
    if (typeof callback !== "function") return;
    const connections = await chatService.getUserConnectionsAndMessages(user._id);
    const roomIds = connections.map((conn) => conn.room_id);
    if (roomIds.length > 0) socket.join(roomIds);

    (callback as (res: Record<string, unknown>) => void)({
      status: true,
      connections,
    });
  });

  on(socket, "get_room_messages", async (rawQuery: unknown, callback?: unknown) => {
    if (typeof callback !== "function") return;
    const query = rawQuery as RoomMessagesQuery;
    const page = await chatService.getRoomMessagesPage(query, userId);

    (callback as (res: Record<string, unknown>) => void)({
      status: true,
      room_id: query.room_id,
      messages: page.messages,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  });

  on(
    socket,
    "create_connection",
    async (rawUserIds: unknown, rawConnType: unknown, rawInfo: unknown, callback?: unknown) => {
      const userIds = Array.isArray(rawUserIds) ? rawUserIds.map(String) : [];
      const connType: ConnectionType = rawConnType === "group" ? "group" : "onetoone";
      const info = (rawInfo as CreateConnectionInfo | null) ?? null;

      const result = await chatService.createConnection(user, userIds, connType, info);
      const reply = typeof callback === "function" ? (callback as (res: Record<string, unknown>) => void) : null;

      if (result.error || !result.connection) {
        reply?.({ error: result.error ?? `Error while creating ${connType}` });
        return;
      }

      socket.join(result.connection.room_id);
      for (const peerId of result.participantIds) {
        namespace.to(peerId).emit("new_connection", result.connection);
      }

      reply?.({
        success: connType === "group" ? "Group created successfully" : "Connection created successfully",
        connection: result.connection,
      });
    }
  );

  on(socket, "online_status", async (rawData: unknown, callback?: unknown) => {
    if (typeof callback !== "function") return;
    const data = rawData as OnlineStatusQuery;
    const targetUserId = data.user_id ?? null;

    if (targetUserId) {
      await chatService.markSeen(data.room_id, userId);
    }

    const presence = targetUserId
      ? await presenceService.getUserPresence(targetUserId)
      : { userId: "", isOnline: false, lastSeen: null };

    const result: OnlineStatusResult = {
      room_id: data.room_id,
      user_id: targetUserId,
      online_status: presence.isOnline,
      lastSeen: presence.lastSeen,
    };

    (callback as (res: OnlineStatusResult) => void)(result);
  });

  on(socket, "send_message", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as ClientMessagePayload;
    const { senderAck, peerBroadcast, delivered } = await chatService.sendMessage(user, data);

    if (typeof callback === "function") {
      (callback as (res: unknown) => void)(senderAck);
    }
    socket.to(data.room_id).emit("recieve_message", peerBroadcast);

    if (delivered && senderAck._id) {
      socket.emit("message_delivered_update", {
        room_id: data.room_id,
        messageIds: [senderAck._id],
        deliveredAt: new Date().toISOString(),
      });
    }
  });

  on(socket, "edit_message", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as EditMessagePayload;
    const result = await chatService.editMessage(user, data);
    const reply = typeof callback === "function" ? (callback as (res: unknown) => void) : null;

    if (!result) {
      reply?.({ error: "Cannot edit this message" });
      return;
    }

    reply?.(result.senderAck);
    socket.to(data.room_id).emit("update_msg", result.peerBroadcast);
  });

  on(socket, "delete_message", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as DeleteMessagePayload;
    const result = await chatService.deleteMessage(user, data);
    const reply = typeof callback === "function" ? (callback as (res: unknown) => void) : null;

    if (!result) {
      reply?.({ error: "Cannot delete this message" });
      return;
    }

    reply?.(result.senderAck);
    if (result.peerBroadcast) {
      socket.to(data.room_id).emit("delete_msg", result.peerBroadcast);
    }
  });

  on(socket, "react_message", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as ReactMessagePayload;
    const reactions = await chatService.reactToMessage(data._id, userId, data.emoji);
    const reply = typeof callback === "function" ? (callback as (res: SocketAckResponse) => void) : null;

    if (!reactions) {
      reply?.({ error: "Message not found" });
      return;
    }

    const payload = { _id: data._id, room_id: data.room_id, reactions };
    namespace.to(data.room_id).emit("message_reaction", payload);
    reply?.({ success: true, data: payload });
  });

  on(socket, "message_delivered", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as MessageDeliveredPayload;
    const { deliveredAt, validIds } = await chatService.markDelivered(data.room_id, data.messageIds ?? []);

    if (validIds.length > 0) {
      socket.to(data.room_id).emit("message_delivered_update", {
        room_id: data.room_id,
        messageIds: validIds,
        deliveredAt,
      });
    }

    if (typeof callback === "function") {
      (callback as (res: SocketAckResponse) => void)({ success: true });
    }
  });

  on(socket, "update_seen", async (rawPayload: unknown, callback?: unknown) => {
    let roomId = "";
    let messageIds: string[] | undefined;

    if (Array.isArray(rawPayload)) {
      const items = rawPayload as UpdateSeenItem[];
      roomId = items[0]?.room_id ?? "";
      messageIds = items.map((item) => item._id).filter((id): id is string => Boolean(id));
    } else if (rawPayload && typeof rawPayload === "object") {
      const obj = rawPayload as { room_id?: string; messageIds?: string[] };
      roomId = obj.room_id ?? "";
      messageIds = obj.messageIds;
    }

    if (roomId) {
      const { updatedIds, seenAt } = await chatService.markSeen(roomId, userId, messageIds);
      if (updatedIds.length > 0) {
        socket.to(roomId).emit("update_view", {
          room_id: roomId,
          messageIds: updatedIds,
          seenBy: userId,
          seenAt,
        });
      }
    }

    if (typeof callback === "function") {
      (callback as (res: SocketAckResponse) => void)({ success: true });
    }
  });

  on(socket, "typing_start", (rawData: unknown) => {
    const data = rawData as TypingPayload;
    if (!data?.room_id) return;
    socket.to(data.room_id).emit("user_typing", {
      room_id: data.room_id,
      userId,
      userName: user.name || user.mobile,
      isTyping: true,
    });
  });

  on(socket, "typing_stop", (rawData: unknown) => {
    const data = rawData as TypingPayload;
    if (!data?.room_id) return;
    socket.to(data.room_id).emit("user_typing", {
      room_id: data.room_id,
      userId,
      userName: user.name || user.mobile,
      isTyping: false,
    });
  });

  on(socket, "disconnecting", async () => {
    const roomsToNotify = Array.from(socket.rooms).filter((room) => room !== socket.id && room !== userId && room !== user.socket_id);
    if (isRedisShuttingDown()) {
      logger.info("chat", `User ${user.name || user.mobile} disconnected (${socket.id})`);
      return;
    }

    const { becameOffline, lastSeen } = await presenceService.removeConnection(userId, socket.id);

    if (becameOffline && roomsToNotify.length > 0 && !isRedisShuttingDown()) {
      try {
        socket.to(roomsToNotify).emit("user_presence", {
          userId,
          online_status: false,
          lastSeen,
        });
      } catch {
        // Adapter client closed during shutdown
      }
    }
    logger.info("chat", `User ${user.name || user.mobile} disconnected (${socket.id})`);
  });
};
