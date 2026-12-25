import type { Document, Types } from "mongoose";
import type { ConnectionType, SerializedChatMessage } from "./message.types.js";

export interface LastMessagePreview {
  _id: Types.ObjectId | string;
  message: string;
  date: string;
}

export interface IConnection {
  _id: Types.ObjectId;
  room_id: string;
  about?: string;
  users: Types.ObjectId[];
  conn_type: ConnectionType;
  conn_name?: string;
  profile?: string;
  createdBy?: Types.ObjectId;
  admins: Types.ObjectId[];
  online_status?: boolean | string;
  unreadCount: number;
  lastMessage?: Types.ObjectId | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IConnectionDocument
  extends Document<Types.ObjectId>,
    Omit<IConnection, "_id"> {}

export interface ConnectionMemberSummary {
  _id: Types.ObjectId | string;
  name?: string;
  phoneNumber: string;
  display_name: string;
  profile?: string;
  about?: string;
  lastSeen?: Date | null;
}

export interface AggregatedConnection {
  _id: Types.ObjectId | string;
  room_id: string;
  conn_type: ConnectionType;
  messages: SerializedChatMessage[];
  lastMessage: LastMessagePreview | null;
  display_name: string;
  profile?: string;
  about: string | null;
  admins: Array<Types.ObjectId | string>;
  users: ConnectionMemberSummary[];
  online_status: boolean;
  lastSeen?: Date | string | null;
  unreadCount: number;
  createdAt?: Date;
  sortField?: string | Date;
}

export interface ChatsPageQuery {
  cursor?: string;
  limit?: number;
}

export interface ChatsPageResult {
  connections: AggregatedConnection[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CreateConnectionInfo {
  conn_name?: string;
  about?: string;
  profile?: string;
}
