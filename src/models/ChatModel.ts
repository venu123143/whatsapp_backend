import mongoose, { Schema } from "mongoose";
import type { IChatMessageDocument } from "../types/index.js";

const replyForSchema = new Schema(
  {
    id: { type: String, required: true },
    message: { type: String, default: "" },
    name: { type: String, default: null },
  },
  { _id: false }
);

const reactionSchema = new Schema(
  {
    userId: { type: String, required: true },
    emoji: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const senderSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: false },
    mobile: { type: String, required: true },
    profile: { type: String, required: false },
  },
  { _id: false }
);

const chatMessageSchema = new Schema<IChatMessageDocument>(
  {
    room_id: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    date: {
      type: String,
      required: true,
    },
    msgType: {
      type: String,
      enum: ["text", "image", "audio", "file", "video", "notification"],
      required: true,
      default: "text",
    },
    sender: {
      type: senderSchema,
      required: true,
    },
    conn_type: {
      type: String,
      enum: ["group", "onetoone"],
      required: true,
    },
    file: {
      type: String,
      default: null,
    },
    seen: {
      type: Boolean,
      required: true,
      default: false,
    },
    seenAt: {
      type: Date,
      default: null,
    },
    seenBy: {
      type: [String],
      default: [],
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ["sent", "delivered", "read"],
      default: "sent",
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
    editedAt: {
      type: Date,
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedFor: {
      type: [String],
      default: [],
    },
    forwarded: {
      type: Boolean,
      default: false,
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    replyFor: {
      type: replyForSchema,
      default: null,
    },
  },
  { collection: "messages", timestamps: false, versionKey: false }
);

chatMessageSchema.index({ room_id: 1, _id: -1 });
chatMessageSchema.index({ room_id: 1, date: -1 });
chatMessageSchema.index({ room_id: 1, seen: 1, "sender.id": 1 });

export default mongoose.model<IChatMessageDocument>("Message", chatMessageSchema);
