import mongoose, { Schema } from "mongoose";
import type { ConnectionType, IConnectionDocument } from "../types/index.js";

const connectionSchema = new Schema<IConnectionDocument>(
  {
    room_id: {
      type: String,
      required: true,
      unique: true,
    },
    conn_type: {
      type: String,
      enum: ["onetoone", "group"],
      required: true,
    },
    conn_name: {
      type: String,
      trim: true,
    },
    about: {
      type: String,
      trim: true,
      default: "",
    },
    online_status: {
      type: Schema.Types.Mixed,
      default: false,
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
    users: [{ type: Schema.Types.ObjectId, ref: "User", required: true }],
    admins: [{ type: Schema.Types.ObjectId, ref: "User" }],
    profile: {
      type: String,
      default: "",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    messages: [{ type: Schema.Types.ObjectId, ref: "Message" }],
  },
  { collection: "connections", timestamps: true, versionKey: false }
);

connectionSchema.index({ users: 1, updatedAt: -1 });
connectionSchema.index({ conn_type: 1, users: 1 });

export type { ConnectionType };
export type IConnection = IConnectionDocument;
export default mongoose.model<IConnectionDocument>("Connection", connectionSchema);
