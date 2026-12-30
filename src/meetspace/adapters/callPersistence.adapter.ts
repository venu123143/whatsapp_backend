import type {
  CreateCallRecordInput,
  FinalizeCallRecordInput,
  MarkCallAnsweredInput,
  MeetspaceCallRecord,
} from "../types/index.js";

/**
 * Persistence contract for Meetspace call lifecycle records.
 * Keeps call orchestration decoupled from MongoDB / Mongoose.
 */
export interface ICallPersistenceAdapter {
  createCall: (input: CreateCallRecordInput) => Promise<MeetspaceCallRecord>;
  findCallById: (call_id: string) => Promise<MeetspaceCallRecord | null>;
  findActiveCallByRoomId: (room_id: string) => Promise<MeetspaceCallRecord | null>;
  findActiveCallsForUser: (user_id: string) => Promise<MeetspaceCallRecord[]>;
  addInvitedUsers: (call_id: string, user_ids: string[]) => Promise<MeetspaceCallRecord | null>;
  markCallAnswered: (input: MarkCallAnsweredInput) => Promise<MeetspaceCallRecord | null>;
  finalizeCall: (input: FinalizeCallRecordInput) => Promise<MeetspaceCallRecord | null>;
}
