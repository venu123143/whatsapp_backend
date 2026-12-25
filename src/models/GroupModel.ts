import mongoose, { Schema } from "mongoose";
import { LIMITS } from "../constants/index.js";
import type { IGroupDocument } from "../types/index.js";

const groupSchema = new Schema<IGroupDocument>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      trim: true,
    },
    socket_id: {
      type: String,
      required: true,
      unique: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    users: [{ type: Schema.Types.ObjectId, ref: "User" }],
    admins: [{ type: Schema.Types.ObjectId, ref: "User" }],
    maxUsers: {
      type: Number,
      default: LIMITS.MAX_GROUP_MEMBERS,
    },
    profile: {
      type: String,
      default: "",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    unreadCount: {
      type: Number,
      default: 0,
    },
    lastMessage: {
      type: Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    chat: [
      {
        type: Schema.Types.ObjectId,
        ref: "Message",
      },
    ],
  },
  { collection: "group", timestamps: true, versionKey: false }
);

groupSchema.index({ users: 1 });
groupSchema.index({ admins: 1 });
groupSchema.index({ createdBy: 1 });

export type IGroup = IGroupDocument;
export default mongoose.model<IGroupDocument>("Group", groupSchema);
