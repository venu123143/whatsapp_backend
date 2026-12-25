import type { Document, Types } from "mongoose";

export type ConnectionType = "onetoone" | "group";

export type MessageType = "text" | "image" | "audio" | "file" | "video" | "notification";

export type MessageDeliveryStatus = "sent" | "delivered" | "read";

export interface MessageSender {
  id: string;
  name?: string;
  mobile: string;
  profile?: string;
}

export interface ReplyReference {
  id: string;
  message: string;
  name: string | null;
}

export interface MessageReaction {
  userId: string;
  emoji: string;
  createdAt: Date;
}

export interface IChatMessage {
  _id: Types.ObjectId;
  room_id: Types.ObjectId;
  message: string;
  date: string;
  msgType: MessageType;
  sender: MessageSender;
  conn_type: ConnectionType;
  file?: string | null;
  seen: boolean;
  seenAt?: Date | null;
  seenBy: string[];
  deliveredAt?: Date | null;
  status: MessageDeliveryStatus;
  isEdited: boolean;
  editedAt?: Date | null;
  isDeleted: boolean;
  deletedAt?: Date | null;
  deletedFor: string[];
  forwarded?: boolean;
  reactions: MessageReaction[];
  replyFor?: ReplyReference | null;
}

export interface IChatMessageDocument
  extends Document<Types.ObjectId>,
    Omit<IChatMessage, "_id"> {}

export interface ClientMessagePayload {
  _id?: string;
  clientTempId?: string;
  room_id: string;
  message: string;
  date?: string;
  msgType: MessageType;
  sender?: Partial<MessageSender>;
  conn_type: ConnectionType;
  file?: string | null;
  seen?: boolean;
  forwarded?: boolean;
  replyFor?: ReplyReference | null;
}

export interface SerializedChatMessage extends Omit<IChatMessage, "_id" | "room_id"> {
  _id: string;
  room_id: string;
  clientTempId?: string;
  send: boolean;
  isMyMsg: boolean;
}

export interface EditMessagePayload {
  _id: string;
  room_id: string;
  message: string;
}

export interface DeleteMessagePayload {
  _id: string;
  room_id: string;
  deleteFor?: "everyone" | "me";
}

export interface ReactMessagePayload {
  _id: string;
  room_id: string;
  emoji: string | null;
}

export interface RoomMessagesQuery {
  room_id: string;
  cursor?: string;
  before?: string;
  limit?: number;
}

export interface CursorPaginationMeta {
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface RoomMessagesPageResult {
  messages: SerializedChatMessage[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface LegacyMessageDocument extends Document<Types.ObjectId> {
  message: string;
  date: Date;
  right: boolean;
  msgType: "text" | "image" | "video" | "notification";
  senderId: string;
  image?: string;
  conn_type: ConnectionType;
  seen: boolean;
  receiverId: string;
  createdAt?: Date;
  updatedAt?: Date;
}
