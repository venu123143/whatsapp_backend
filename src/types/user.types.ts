import type { Document, Types } from "mongoose";

export interface IUser {
  _id: Types.ObjectId;
  name?: string;
  socket_id: string;
  about?: string;
  mobile: string;
  profile?: string;
  unreadCount: number;
  lastMessage: Types.ObjectId | null;
  loginType?: string;
  status?: string;
  online_status: boolean | string;
  lastSeen?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
  chat: Types.ObjectId[];
}

export interface IUserDocument extends Document<Types.ObjectId>, Omit<IUser, "_id"> {}

export interface UserSummary {
  _id: string;
  socket_id: string;
  name?: string;
  mobile: string;
  profile?: string;
  about?: string;
  online_status?: boolean;
  lastSeen?: Date | null;
}

export interface UpdateUserDto {
  name?: string;
  about?: string;
  profile?: string;
}

export interface UploadedAsset {
  url: string;
  asset_id?: string;
  public_id?: string;
}

export interface UploadedS3File {
  filename: string;
  url: string;
  mimetype?: string;
  size?: number;
  originalName?: string;
  category?: string;
}

export interface UserPresenceState {
  userId: string;
  isOnline: boolean;
  lastSeen: string | null;
}
