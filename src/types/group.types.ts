import type { Document, Types } from "mongoose";

export interface IGroup {
  _id: Types.ObjectId;
  name: string;
  socket_id: string;
  status?: string;
  description?: string;
  unreadCount: number;
  users: Types.ObjectId[];
  admins: Types.ObjectId[];
  maxUsers: number;
  profile?: string;
  createdBy: Types.ObjectId;
  lastMessage?: Types.ObjectId | null;
  chat: Types.ObjectId[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IGroupDocument
  extends Document<Types.ObjectId>,
    Omit<IGroup, "_id"> {}

export interface CreateGroupDto {
  name: string;
  users: string[];
  description?: string;
  status?: string;
  profile?: string;
}

export interface UpdateGroupDto {
  name?: string;
  description?: string;
  status?: string;
  profile?: string;
}
