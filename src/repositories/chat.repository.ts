import type { Types } from "mongoose";
import { MESSAGE_CONSTANTS } from "../constants/index.js";
import ChatModel from "../models/ChatModel.js";
import type {
  ConnectionType,
  IChatMessageDocument,
  MessageDeliveryStatus,
  MessageReaction,
  MessageSender,
  MessageType,
  ReplyReference,
} from "../types/index.js";

export interface CreateChatMessageInput {
  room_id: Types.ObjectId;
  message: string;
  date: string;
  msgType: MessageType;
  sender: MessageSender;
  conn_type: ConnectionType;
  file?: string | null;
  seen?: boolean;
  status?: MessageDeliveryStatus;
  deliveredAt?: Date | null;
  forwarded?: boolean;
  replyFor?: ReplyReference | null;
}

export const chatRepository = {
  create: (input: CreateChatMessageInput): Promise<IChatMessageDocument> =>
    ChatModel.create(input),

  findById: (id: string | Types.ObjectId): Promise<IChatMessageDocument | null> =>
    ChatModel.findById(id).exec(),

  findRoomMessages: (roomId: Types.ObjectId, userId: string, limit: number, options: { cursorId?: Types.ObjectId; beforeIso?: string } = {}): Promise<IChatMessageDocument[]> => {
    const filter: Record<string, unknown> = {
      room_id: roomId,
      deletedFor: { $ne: userId },
    };
    if (options.cursorId) {
      filter._id = { $lt: options.cursorId };
      return ChatModel.find(filter)
        .select("-deletedFor")
        .sort({ _id: -1 })
        .limit(limit + 1)
        .lean<IChatMessageDocument[]>()
        .exec();
    }
    if (options.beforeIso) {
      filter.date = { $lt: options.beforeIso };
      return ChatModel.find(filter)
        .select("-deletedFor")
        .sort({ date: -1, _id: -1 })
        .limit(limit + 1)
        .lean<IChatMessageDocument[]>()
        .exec();
    }
    return ChatModel.find(filter)
      .select("-deletedFor")
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean<IChatMessageDocument[]>()
      .exec();
  },

  editById: (id: string | Types.ObjectId, nextMessage: string): Promise<IChatMessageDocument | null> =>
    ChatModel.findByIdAndUpdate(
      id,
      {
        $set: {
          message: nextMessage,
          isEdited: true,
          editedAt: new Date(),
        },
      },
      { returnDocument: "after" }
    ).exec(),

  softDeleteForEveryone: (id: string | Types.ObjectId): Promise<IChatMessageDocument | null> =>
    ChatModel.findByIdAndUpdate(
      id,
      {
        $set: {
          message: MESSAGE_CONSTANTS.DELETED_TEXT,
          file: null,
          isDeleted: true,
          deletedAt: new Date(),
        },
      },
      { returnDocument: "after" }
    ).exec(),

  deleteForUser: (id: string | Types.ObjectId, userId: string): Promise<IChatMessageDocument | null> =>
    ChatModel.findByIdAndUpdate(id, { $addToSet: { deletedFor: userId } }, { returnDocument: "after" }).exec(),

  markMessagesDelivered: (roomId: Types.ObjectId, messageIds: Types.ObjectId[], deliveredAt: Date): Promise<unknown> =>
    ChatModel.updateMany({ _id: { $in: messageIds }, room_id: roomId, status: "sent" }, { $set: { status: "delivered", deliveredAt } }).exec(),

  markMessagesSeen: async (roomId: Types.ObjectId, viewerId: string, messageIds: Types.ObjectId[] | null, seenAt: Date): Promise<string[]> => {
    const query: Record<string, unknown> = {
      room_id: roomId,
      "sender.id": { $ne: viewerId },
      seen: false,
    };
    if (messageIds && messageIds.length > 0) {
      query._id = { $in: messageIds };
    }

    const targets = await ChatModel.find(query)
      .select("_id")
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();

    if (targets.length === 0) return [];
    const targetIds = targets.map((t) => t._id);

    await ChatModel.updateMany(
      { _id: { $in: targetIds } },
      {
        $set: { seen: true, seenAt, status: "read" },
        $addToSet: { seenBy: viewerId },
      }
    ).exec();

    return targetIds.map((id) => id.toString());
  },

  setReaction: async (messageId: string | Types.ObjectId, userId: string, emoji: string | null): Promise<MessageReaction[] | null> => {
    const doc = await ChatModel.findById(messageId).exec();
    if (!doc) return null;

    doc.reactions = doc.reactions.filter((r) => r.userId !== userId);
    if (emoji && emoji.trim()) {
      doc.reactions.push({ userId, emoji: emoji.trim(), createdAt: new Date() });
    }
    await doc.save();
    return doc.reactions;
  },
};
