import mongoose, { Schema, type Document, type Types } from "mongoose";
import type { MeetspaceCallStatus, MeetspaceCallType, MeetspaceEndReason } from "../types/index.js";

export interface IMeetspaceCallDocument extends Document<Types.ObjectId> {
  room_id: string;
  title?: string;
  call_type: MeetspaceCallType;
  is_group_call: boolean;
  status: MeetspaceCallStatus;
  caller_id: string;
  invited_user_ids: string[];
  joined_user_ids: string[];
  started_at: Date;
  answered_at: Date | null;
  ended_at: Date | null;
  ended_by: string | null;
  end_reason: MeetspaceEndReason | null;
  duration_seconds: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const meetspace_call_schema = new Schema<IMeetspaceCallDocument>(
  {
    room_id: {
      type: String,
      required: true,
      index: true,
    },
    title: {
      type: String,
      trim: true,
    },
    call_type: {
      type: String,
      enum: ["audio", "video"],
      required: true,
      default: "video",
    },
    is_group_call: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ["ringing", "live", "completed", "missed", "rejected", "cancelled", "busy", "failed"],
      required: true,
      default: "ringing",
    },
    caller_id: {
      type: String,
      required: true,
      index: true,
    },
    invited_user_ids: {
      type: [String],
      default: [],
    },
    joined_user_ids: {
      type: [String],
      default: [],
    },
    started_at: {
      type: Date,
      required: true,
      default: Date.now,
    },
    answered_at: {
      type: Date,
      default: null,
    },
    ended_at: {
      type: Date,
      default: null,
    },
    ended_by: {
      type: String,
      default: null,
    },
    end_reason: {
      type: String,
      enum: ["completed", "rejected", "cancelled", "missed", "timeout", "busy", "disconnect", "error", null],
      default: null,
    },
    duration_seconds: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { collection: "meetspace_calls", timestamps: true, versionKey: false }
);

meetspace_call_schema.index({ room_id: 1, status: 1 });
meetspace_call_schema.index({ invited_user_ids: 1, status: 1 });
meetspace_call_schema.index({ joined_user_ids: 1, status: 1 });
meetspace_call_schema.index({ caller_id: 1, createdAt: -1 });

export const MeetspaceCallModel =
  (mongoose.models.MeetspaceCall as mongoose.Model<IMeetspaceCallDocument> | undefined) ??
  mongoose.model<IMeetspaceCallDocument>("MeetspaceCall", meetspace_call_schema);
