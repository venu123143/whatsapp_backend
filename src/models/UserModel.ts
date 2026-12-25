import mongoose, { Schema } from "mongoose";
import type { IUserDocument } from "../types/index.js";

const userSchema = new Schema<IUserDocument>(
  {
    name: {
      type: String,
      trim: true,
    },
    socket_id: {
      type: String,
      required: true,
      unique: true,
    },
    about: {
      type: String,
      trim: true,
      default: "",
    },
    mobile: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    profile: {
      type: String,
      default: "",
    },
    loginType: {
      type: String,
    },
    status: {
      type: String,
    },
    online_status: {
      type: Schema.Types.Mixed,
      default: false,
    },
    lastSeen: {
      type: Date,
      default: null,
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
  { collection: "users", timestamps: true, versionKey: false }
);

userSchema.index({ name: 1 });

export type IUser = IUserDocument;
export default mongoose.model<IUserDocument>("User", userSchema);
