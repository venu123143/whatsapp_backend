import mongoose, { Schema } from "mongoose";
import type { ICallDocument } from "../types/index.js";

const callsSchema = new Schema<ICallDocument>(
  {
    title: {
      type: String,
      trim: true,
    },
    roomId: {
      type: String,
      index: true,
    },
    socketId: {
      type: String,
      required: true,
      unique: true,
    },
    status: {
      type: String,
      enum: ["ringing", "live", "completed", "missed", "rejected", "cancelled", "failed"],
      required: true,
      default: "ringing",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "User",
    },
    receivers: [
      {
        type: Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    joinedUsers: [
      {
        type: Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    callType: {
      type: String,
      enum: ["video_call", "audio_call"],
      required: true,
      default: "video_call",
    },
    isGroupCall: {
      type: Boolean,
      default: false,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    answeredAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    endedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    endReason: {
      type: String,
      enum: ["completed", "rejected", "cancelled", "missed", "timeout", "disconnect", "error", null],
      default: null,
    },
    callDuration: {
      type: Number,
      default: 0,
      min: 0,
    },
    pin: {
      type: String,
    },
  },
  { collection: "calls", timestamps: true, versionKey: false }
);

callsSchema.index({ createdBy: 1, createdAt: -1 });
callsSchema.index({ receivers: 1, createdAt: -1 });
callsSchema.index({ joinedUsers: 1, createdAt: -1 });
callsSchema.index({ status: 1, createdAt: -1 });
callsSchema.index({ roomId: 1, status: 1 });

export type ICalls = ICallDocument;
export default mongoose.model<ICallDocument>("Calls", callsSchema);
