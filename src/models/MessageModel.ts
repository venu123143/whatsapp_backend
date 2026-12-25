import mongoose, { Schema } from "mongoose";
import type { LegacyMessageDocument } from "../types/index.js";

const legacyMessageSchema = new Schema<LegacyMessageDocument>(
  {
    message: {
      type: String,
      required: true,
      default: "",
    },
    date: {
      type: Date,
      required: true,
      default: Date.now,
    },
    right: {
      type: Boolean,
      required: true,
      default: true,
    },
    msgType: {
      type: String,
      required: true,
      enum: ["text", "image", "video", "notification"],
      default: "text",
    },
    senderId: {
      type: String,
      required: true,
      default: "",
    },
    conn_type: {
      type: String,
      required: true,
      enum: ["group", "onetoone"],
      default: "onetoone",
    },
    receiverId: {
      type: String,
      required: true,
      default: "",
    },
    image: {
      type: String,
    },
    seen: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  { timestamps: true, versionKey: false }
);

legacyMessageSchema.index({ receiverId: 1, createdAt: -1 });

export type IChatMessage = LegacyMessageDocument;
export default mongoose.model<LegacyMessageDocument>("ChatMessage", legacyMessageSchema);
