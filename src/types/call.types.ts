import type { Document, Types } from "mongoose";
import type { UserSummary } from "./user.types.js";

export type CallType = "video_call" | "audio_call";
export type CallTypeInput = CallType | "video" | "audio";

export type CallStatus =
  | "ringing"
  | "live"
  | "completed"
  | "missed"
  | "rejected"
  | "cancelled"
  | "failed";

export type CallEndReason =
  | "completed"
  | "rejected"
  | "cancelled"
  | "missed"
  | "timeout"
  | "disconnect"
  | "error";

export interface ICall {
  _id: Types.ObjectId;
  title?: string;
  roomId?: string;
  socketId: string;
  status: CallStatus;
  createdBy: Types.ObjectId;
  receivers: Types.ObjectId[];
  joinedUsers: Types.ObjectId[];
  callType: CallType;
  isGroupCall: boolean;
  startedAt: Date;
  answeredAt?: Date | null;
  endedAt?: Date | null;
  endedBy?: Types.ObjectId | null;
  endReason?: CallEndReason | null;
  callDuration: number;
  pin?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ICallDocument extends Document<Types.ObjectId>, Omit<ICall, "_id"> {}

export interface CreateCallDto {
  title?: string;
  callType?: CallTypeInput;
  pin?: string;
  roomId?: string;
  isGroupCall?: boolean;
  receivers?: string[];
}

export interface UpdateCallDto {
  status?: CallStatus;
  userId?: string;
  callDuration?: number;
  endReason?: CallEndReason;
}

export interface InitiateWsCallInput {
  roomId: string;
  callerId: string;
  callType?: CallTypeInput;
  title?: string;
  isGroupCall?: boolean;
  receivers?: string[];
}

export interface FinalizeWsCallInput {
  callId?: string;
  roomId?: string;
  endedByUserId?: string;
  reason: CallEndReason;
  explicitStatus?: CallStatus;
}

export interface FinalizedCallResult {
  call: ICallDocument;
  status: CallStatus;
  callDuration: number;
  endedAt: Date;
  endReason: CallEndReason;
}

export interface ActiveCallSession {
  callId: string;
  roomId: string;
  callerId: string;
  callType: CallType;
  isGroupCall: boolean;
  startedAt: string;
  answeredAt: string | null;
  participantIds: string[];
}

export interface CallSignalOfferPayload {
  to: string;
  offer: Record<string, unknown>;
  callType?: CallTypeInput;
  callId?: string;
  title?: string;
  isGroupCall?: boolean;
}

export interface CallSignalAnswerPayload {
  to: string;
  answer: Record<string, unknown>;
  callId?: string;
}

export interface CallSignalCandidatePayload {
  to: string;
  candidate: Record<string, unknown>;
  callId?: string;
}

export interface CallSignalStopPayload {
  to: string;
  callId?: string;
  reason?: CallEndReason;
}

export interface CallMediaStatePayload {
  to: string;
  callId?: string;
  audioMuted?: boolean;
  videoMuted?: boolean;
}

export interface CallOfferRelayPayload {
  offer: Record<string, unknown>;
  from: string;
  callId: string;
  callType: CallType;
  caller: Pick<UserSummary, "_id" | "name" | "mobile" | "profile">;
  isGroupCall: boolean;
  startedAt: string;
}

export interface CallAnswerRelayPayload {
  answer: Record<string, unknown>;
  from: string;
  callId: string | null;
  answeredAt: string;
  answeredBy: string;
}

export interface CallStopRelayPayload {
  from: string;
  callId: string | null;
  status: CallStatus | null;
  callDuration: number;
  endedAt: string;
  endedBy: string | null;
  endReason: CallEndReason;
}
