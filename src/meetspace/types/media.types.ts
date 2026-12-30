import type {
  Consumer,
  DtlsParameters,
  IceCandidate,
  IceParameters,
  MediaKind,
  Producer,
  Router,
  RtpCapabilities,
  RtpParameters,
  SctpParameters,
  WebRtcTransport,
} from "mediasoup/types";
import type { MeetspaceCallType, MeetspaceUserIdentity } from "./call.types.js";

export type TransportDirection = "send" | "recv";

export type MediaTrackType = "audio" | "video" | "screen";

export interface PeerMediaState {
  is_audio_muted: boolean;
  is_video_muted: boolean;
  is_screen_sharing: boolean;
  is_hand_raised: boolean;
}

export interface TransportEntry {
  transport: WebRtcTransport;
  direction: TransportDirection;
}

export interface ProducerSummary {
  producer_id: string;
  kind: MediaKind;
  media_type: MediaTrackType;
  paused: boolean;
}

export interface PeerSnapshot {
  peer_id: string;
  user_id: string;
  name: string;
  profile?: string;
  media_state: PeerMediaState;
  producers: ProducerSummary[];
}

export interface RoomSnapshot {
  room_id: string;
  call_type: MeetspaceCallType;
  is_locked: boolean;
  is_recording: boolean;
  peers: PeerSnapshot[];
}

export interface PeerRecord {
  peer_id: string;
  user: MeetspaceUserIdentity;
  transports: Map<string, TransportEntry>;
  producers: Map<string, Producer>;
  consumers: Map<string, Consumer>;
  media_state: PeerMediaState;
  joined_at: Date;
}

export interface InCallChatMessage {
  message_id: string;
  room_id: string;
  peer_id: string;
  user_id: string;
  sender_name: string;
  sender_profile?: string;
  message: string;
  timestamp: string;
  liked_by: string[];
}

export interface RoomRecord {
  room_id: string;
  router: Router;
  call_type: MeetspaceCallType;
  host_user_id: string;
  password?: string;
  peers: Map<string, PeerRecord>;
  chat_messages: InCallChatMessage[];
  active_call_id?: string;
  is_locked: boolean;
  is_recording: boolean;
  created_at: Date;
}

export interface TransportParamsPayload {
  id: string;
  ice_parameters: IceParameters;
  ice_candidates: IceCandidate[];
  dtls_parameters: DtlsParameters;
  sctp_parameters?: SctpParameters;
}

export interface ConsumerPayload {
  consumer_id: string;
  producer_id: string;
  peer_id: string;
  user_id: string;
  name: string;
  kind: MediaKind;
  media_type: MediaTrackType;
  rtp_parameters: RtpParameters;
  producer_paused: boolean;
}

export interface RoomJoinResponse {
  room_id: string;
  self_id: string;
  rtp_capabilities: RtpCapabilities;
  room_snapshot: RoomSnapshot;
}

export interface ProducePayload {
  room_id: string;
  transport_id: string;
  kind: MediaKind;
  rtp_parameters: RtpParameters;
  media_type?: MediaTrackType;
}

export interface ConsumeBatchPayload {
  room_id: string;
  producer_ids: string[];
  rtp_capabilities: RtpCapabilities;
}

export interface ConnectTransportPayload {
  room_id: string;
  transport_id: string;
  dtls_parameters: DtlsParameters;
}
