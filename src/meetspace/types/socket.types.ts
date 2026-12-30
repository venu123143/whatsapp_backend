import type { Namespace, Socket } from "socket.io";
import type {
  ActiveCallSummary,
  CallEndedEventPayload,
  MeetspaceCallStatus,
  MeetspaceCallType,
  MeetspaceEndReason,
  MeetspaceUserIdentity,
} from "./call.types.js";
import type {
  ConnectTransportPayload,
  ConsumeBatchPayload,
  ConsumerPayload,
  InCallChatMessage,
  MediaTrackType,
  PeerMediaState,
  ProducePayload,
  ProducerSummary,
  RoomJoinResponse,
  TransportDirection,
  TransportParamsPayload,
} from "./media.types.js";

export interface MeetspaceAck<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export type MeetspaceAckCallback<T = unknown> = (response: MeetspaceAck<T>) => void;

export interface MeetspaceClientToServerEvents {
  // Room lifecycle
  "room:create": (payload: { room_id: string; call_type?: MeetspaceCallType; password?: string }, callback?: MeetspaceAckCallback<RoomJoinResponse>) => void;
  "room:join": (payload: { room_id: string; password?: string }, callback?: MeetspaceAckCallback<RoomJoinResponse>) => void;
  "room:leave": (payload: { room_id: string }, callback?: MeetspaceAckCallback<{ left: boolean }>) => void;
  "room:toggle_lock": (payload: { room_id: string; is_locked: boolean }, callback?: MeetspaceAckCallback<{ is_locked: boolean }>) => void;

  // WhatsApp-style call lifecycle
  "call:initiate": (payload: { room_id: string; target_user_ids: string[]; call_type: MeetspaceCallType; title?: string; is_group_call?: boolean }, callback?: MeetspaceAckCallback<ActiveCallSummary>) => void;
  "call:accept": (payload: { room_id: string; call_id: string }, callback?: MeetspaceAckCallback<ActiveCallSummary>) => void;
  "call:reject": (payload: { room_id: string; call_id: string }, callback?: MeetspaceAckCallback<{ status: MeetspaceCallStatus }>) => void;
  "call:busy": (payload: { room_id: string; call_id: string }, callback?: MeetspaceAckCallback<{ status: MeetspaceCallStatus }>) => void;
  "call:cancel": (payload: { room_id: string; call_id: string }, callback?: MeetspaceAckCallback<{ status: MeetspaceCallStatus }>) => void;
  "call:end": (payload: { room_id: string; call_id?: string; reason?: MeetspaceEndReason }, callback?: MeetspaceAckCallback<{ call_id: string; status: MeetspaceCallStatus; duration_seconds: number }>) => void;
  "call:invite": (payload: { room_id: string; call_id: string; user_ids: string[] }, callback?: MeetspaceAckCallback<{ invited_user_ids: string[] }>) => void;
  "call:media_state": (payload: { room_id: string; patch: Partial<Pick<PeerMediaState, "is_audio_muted" | "is_video_muted" | "is_hand_raised">> }, callback?: MeetspaceAckCallback<PeerMediaState>) => void;

  // Mediasoup SFU media transport
  "media:create_transport": (payload: { room_id: string; direction: TransportDirection }, callback?: MeetspaceAckCallback<TransportParamsPayload>) => void;
  "media:connect_transport": (payload: ConnectTransportPayload, callback?: MeetspaceAckCallback<{ connected: boolean }>) => void;
  "media:produce": (payload: ProducePayload, callback?: MeetspaceAckCallback<{ producer_id: string }>) => void;
  "media:consume_batch": (payload: ConsumeBatchPayload, callback?: MeetspaceAckCallback<{ consumers: ConsumerPayload[] }>) => void;
  "media:resume_consumers": (payload: { room_id: string; consumer_ids: string[] }, callback?: MeetspaceAckCallback<{ resumed_count: number }>) => void;
  "media:pause_producer": (payload: { room_id: string; producer_id: string }, callback?: MeetspaceAckCallback<{ paused: boolean }>) => void;
  "media:resume_producer": (payload: { room_id: string; producer_id: string }, callback?: MeetspaceAckCallback<{ paused: boolean }>) => void;
  "media:close_producer": (payload: { room_id: string; producer_id: string }, callback?: MeetspaceAckCallback<{ closed: boolean }>) => void;

  // Screen sharing
  "screen:start": (payload: { room_id: string }, callback?: MeetspaceAckCallback<{ active: boolean }>) => void;
  "screen:stop": (payload: { room_id: string }, callback?: MeetspaceAckCallback<{ active: boolean }>) => void;

  // In-call ephemeral chat
  "chat:send": (payload: { room_id: string; message: string }, callback?: MeetspaceAckCallback<InCallChatMessage>) => void;
  "chat:history": (payload: { room_id: string }, callback?: MeetspaceAckCallback<{ messages: InCallChatMessage[] }>) => void;
  "chat:like": (payload: { room_id: string; message_id: string }, callback?: MeetspaceAckCallback<{ message_id: string; like_count: number }>) => void;
}

export interface MeetspaceServerToClientEvents {
  // Room events
  "room:peer_joined": (payload: { room_id: string; peer_id: string; user: MeetspaceUserIdentity; media_state: PeerMediaState }) => void;
  "room:peer_left": (payload: { room_id: string; peer_id: string; user_id: string }) => void;
  "room:lock_changed": (payload: { room_id: string; is_locked: boolean }) => void;

  // Call lifecycle events
  "call:incoming": (payload: { call: ActiveCallSummary; caller: MeetspaceUserIdentity; title?: string }) => void;
  "call:accepted": (payload: { room_id: string; call_id: string; user: MeetspaceUserIdentity; answered_at: string }) => void;
  "call:rejected": (payload: { room_id: string; call_id: string; user_id: string; status: MeetspaceCallStatus }) => void;
  "call:busy": (payload: { room_id: string; call_id: string; user_id: string }) => void;
  "call:missed": (payload: { room_id: string; call_id: string; ended_at: string }) => void;
  "call:ended": (payload: CallEndedEventPayload) => void;
  "call:media_state": (payload: { room_id: string; peer_id: string; user_id: string; media_state: PeerMediaState }) => void;

  // SFU media events
  "media:producers_added": (payload: { room_id: string; peer_id: string; user_id: string; name: string; media_state: PeerMediaState; producers: ProducerSummary[] }) => void;
  "media:producers_closed": (payload: { room_id: string; peer_id: string; producer_ids: string[] }) => void;
  "media:producer_paused": (payload: { room_id: string; peer_id: string; producer_id: string; media_type: MediaTrackType; paused: boolean }) => void;
  "media:consumer_closed": (payload: { room_id: string; consumer_id: string }) => void;

  // Screen share events
  "screen:state_changed": (payload: { room_id: string; peer_id: string; user_id: string; name: string; is_screen_sharing: boolean }) => void;

  // In-call chat events
  "chat:new_message": (payload: InCallChatMessage) => void;
  "chat:message_liked": (payload: { room_id: string; message_id: string; like_count: number; liked_by: string[] }) => void;
}

export interface MeetspaceSocketData {
  user?: MeetspaceUserIdentity;
}

export type MeetspaceSocket = Socket<
  MeetspaceClientToServerEvents,
  MeetspaceServerToClientEvents,
  Record<string, never>,
  MeetspaceSocketData
> & {
  user?: {
    _id: { toString(): string };
    name?: string;
    mobile: string;
    profile?: string;
  };
};

export type MeetspaceNamespace = Namespace<
  MeetspaceClientToServerEvents,
  MeetspaceServerToClientEvents,
  Record<string, never>,
  MeetspaceSocketData
>;

export interface MeetspaceLogger {
  info: (scope: string, message: string) => void;
  warn: (scope: string, message: string) => void;
  error: (scope: string, message: string, error?: unknown) => void;
}
