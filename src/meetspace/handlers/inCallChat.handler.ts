import { randomUUID } from "crypto";
import type { InCallChatMessage, MeetspaceAckCallback } from "../types/index.js";
import type { MeetspaceHandlerContext } from "../socket/socketHelpers.js";
import { BaseMeetspaceHandler } from "./base.handler.js";

interface SendChatPayload {
  room_id?: string;
  message?: string;
}

interface ChatHistoryPayload {
  room_id?: string;
}

interface LikeMessagePayload {
  room_id?: string;
  message_id?: string;
}

export class InCallChatHandler extends BaseMeetspaceHandler {
  constructor(context: MeetspaceHandlerContext) {
    super(context);
  }

  public register(): void {
    this.on("chat:send", (raw_payload, raw_cb) => this.handleSendMessage(raw_payload, raw_cb));
    this.on("chat:history", (raw_payload, raw_cb) => this.handleGetHistory(raw_payload, raw_cb));
    this.on("chat:like", (raw_payload, raw_cb) => this.handleToggleLike(raw_payload, raw_cb));
  }

  private handleSendMessage(raw_payload: unknown, raw_cb: unknown): void {
    const payload = raw_payload as SendChatPayload;
    const callback = raw_cb as MeetspaceAckCallback<InCallChatMessage> | undefined;
    const { namespace, socket, user, room_registry, chat_rate_limiter } = this.context;

    if (!chat_rate_limiter.consume(socket.id)) {
      this.ackError(callback, "Chat rate limit exceeded", "RATE_LIMITED");
      return;
    }

    const room_id = payload?.room_id?.trim();
    const message_text = payload?.message?.trim();
    if (!room_id || !message_text) {
      this.ackError(callback, "room_id and message are required", "VALIDATION_ERROR");
      return;
    }

    if (!room_registry.getPeer(room_id, socket.id)) {
      this.ackError(callback, "Join the room before sending chat messages", "PEER_NOT_FOUND");
      return;
    }

    const chat_message: InCallChatMessage = {
      message_id: randomUUID(),
      room_id,
      peer_id: socket.id,
      user_id: user.user_id,
      sender_name: user.name,
      sender_profile: user.profile,
      message: message_text,
      timestamp: new Date().toISOString(),
      liked_by: [],
    };

    room_registry.addChatMessage(room_id, chat_message);
    namespace.to(room_id).emit("chat:new_message", chat_message);
    this.ackSuccess(callback, chat_message);
  }

  private handleGetHistory(raw_payload: unknown, raw_cb: unknown): void {
    const payload = raw_payload as ChatHistoryPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ messages: InCallChatMessage[] }> | undefined;

    const room_id = payload?.room_id?.trim();
    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    this.ackSuccess(callback, { messages: this.context.room_registry.getChatMessages(room_id) });
  }

  private handleToggleLike(raw_payload: unknown, raw_cb: unknown): void {
    const payload = raw_payload as LikeMessagePayload;
    const callback = raw_cb as MeetspaceAckCallback<{ message_id: string; like_count: number }> | undefined;
    const { namespace, socket, user, room_registry, chat_rate_limiter } = this.context;

    if (!chat_rate_limiter.consume(socket.id)) {
      this.ackError(callback, "Chat rate limit exceeded", "RATE_LIMITED");
      return;
    }

    const room_id = payload?.room_id?.trim();
    const message_id = payload?.message_id?.trim();
    if (!room_id || !message_id) {
      this.ackError(callback, "room_id and message_id are required", "VALIDATION_ERROR");
      return;
    }

    const updated_message = room_registry.toggleMessageLike(room_id, message_id, user.user_id);
    if (!updated_message) {
      this.ackError(callback, "Message not found", "MESSAGE_NOT_FOUND");
      return;
    }

    const like_payload = {
      room_id,
      message_id,
      like_count: updated_message.liked_by.length,
      liked_by: [...updated_message.liked_by],
    };
    namespace.to(room_id).emit("chat:message_liked", like_payload);
    this.ackSuccess(callback, { message_id, like_count: like_payload.like_count });
  }
}
