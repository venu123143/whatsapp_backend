import type { RouterRtpCodecCapability } from "mediasoup/types";
import type { PeerMediaState } from "../types/index.js";

export const MEETSPACE_NAMESPACE = "/meetspace" as const;

export const MEETSPACE_LIMITS = {
  MAX_PEERS_PER_ROOM: 32,
  MAX_CHAT_HISTORY: 100,
  CHAT_RATE_CAPACITY: 20,
  CHAT_RATE_REFILL_PER_SECOND: 5,
  RING_TIMEOUT_MS: 45_000,
  MAX_INCOMING_BITRATE: 1_500_000,
  MAX_OUTGOING_BITRATE: 1_500_000,
  INITIAL_OUTGOING_BITRATE: 1_000_000,
  ICE_CONSENT_TIMEOUT_SECONDS: 20,
  WORKER_RESTART_DELAY_MS: 1_500,
} as const;

export const MEETSPACE_LOG_TAGS = [
  "info",
  "ice",
  "dtls",
  "rtp",
  "srtp",
  "rtcp",
  "rtx",
  "bwe",
  "score",
  "simulcast",
  "svc",
  "sctp",
] as const;

export const DEFAULT_MEDIA_STATE: Readonly<PeerMediaState> = {
  is_audio_muted: false,
  is_video_muted: false,
  is_screen_sharing: false,
  is_hand_raised: false,
};

export const TERMINAL_CALL_STATUSES = new Set([
  "completed",
  "missed",
  "rejected",
  "cancelled",
  "busy",
  "failed",
]);

export const MEETSPACE_MEDIA_CODECS: RouterRtpCodecCapability[] = [
  {
    kind: "audio",
    mimeType: "audio/opus",
    clockRate: 48000,
    channels: 2,
    preferredPayloadType: 96,
    rtcpFeedback: [{ type: "nack" }, { type: "nack", parameter: "pli" }],
  },
  {
    kind: "video",
    mimeType: "video/VP8",
    clockRate: 90000,
    parameters: {
      "x-google-start-bitrate": 1000,
    },
    preferredPayloadType: 97,
    rtcpFeedback: [
      { type: "nack" },
      { type: "ccm", parameter: "fir" },
      { type: "goog-remb" },
    ],
  },
  {
    kind: "video",
    mimeType: "video/VP9",
    clockRate: 90000,
    parameters: {
      "profile-id": 2,
      "x-google-start-bitrate": 1000,
    },
  },
  {
    kind: "video",
    mimeType: "video/h264",
    clockRate: 90000,
    parameters: {
      "packetization-mode": 1,
      "profile-level-id": "4d0032",
      "level-asymmetry-allowed": 1,
      "x-google-start-bitrate": 1000,
    },
  },
  {
    kind: "video",
    mimeType: "video/h264",
    clockRate: 90000,
    parameters: {
      "packetization-mode": 1,
      "profile-level-id": "42e01f",
      "level-asymmetry-allowed": 1,
      "x-google-start-bitrate": 1000,
    },
  },
];
