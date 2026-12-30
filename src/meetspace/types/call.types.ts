export type MeetspaceCallType = "audio" | "video";

export type MeetspaceCallStatus =
  | "ringing"
  | "live"
  | "completed"
  | "missed"
  | "rejected"
  | "cancelled"
  | "busy"
  | "failed";

export type MeetspaceEndReason =
  | "completed"
  | "rejected"
  | "cancelled"
  | "missed"
  | "timeout"
  | "busy"
  | "disconnect"
  | "error";

export interface MeetspaceUserIdentity {
  user_id: string;
  name: string;
  mobile: string;
  profile?: string;
}

export interface MeetspaceCallRecord {
  call_id: string;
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
}

export interface CreateCallRecordInput {
  room_id: string;
  title?: string;
  call_type: MeetspaceCallType;
  is_group_call: boolean;
  caller_id: string;
  invited_user_ids: string[];
  started_at: Date;
}

export interface MarkCallAnsweredInput {
  call_id: string;
  user_id: string;
  answered_at: Date;
}

export interface FinalizeCallRecordInput {
  call_id: string;
  status: MeetspaceCallStatus;
  ended_at: Date;
  ended_by: string | null;
  end_reason: MeetspaceEndReason;
  duration_seconds: number;
}

export interface ActiveCallSummary {
  call_id: string;
  room_id: string;
  call_type: MeetspaceCallType;
  is_group_call: boolean;
  status: MeetspaceCallStatus;
  caller_id: string;
  invited_user_ids: string[];
  joined_user_ids: string[];
  started_at: string;
  answered_at: string | null;
}

export interface CallLogNotification {
  call_id: string;
  room_id: string;
  status: MeetspaceCallStatus;
  duration_seconds: number;
  ended_at: string;
  end_reason: MeetspaceEndReason;
}

export interface CallEndedPayload {
  call_id: string;
  status: MeetspaceCallStatus;
  duration_seconds: number;
  ended_at: string;
  ended_by: string | null;
  end_reason: MeetspaceEndReason;
}

export interface CallEndedEventPayload extends CallEndedPayload {
  room_id: string;
}
