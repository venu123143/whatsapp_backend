export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
} as const;

export const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5052",
  "https://vchat.nerchuko.in",
  "https://whatsappapi.nerchuko.in",
] as const;

export const SESSION_HEADERS = ["sessionID", "sessionId", "sessionid"] as const;

const ACCESS_TOKEN_TTL_MINUTES = 15;
const REFRESH_TOKEN_TTL_DAYS = 30;

export const AUTH_CONSTANTS = {
  ACCESS_COOKIE: "accessToken",
  REFRESH_COOKIE: "refreshToken",
  SESSION_COOKIE_NAME: "loginSession",
  ACCESS_TOKEN_TTL: `${ACCESS_TOKEN_TTL_MINUTES}m` as const,
  ACCESS_TOKEN_TTL_SECONDS: ACCESS_TOKEN_TTL_MINUTES * 60,
  ACCESS_TOKEN_TTL_MS: ACCESS_TOKEN_TTL_MINUTES * 60 * 1000,
  REFRESH_TOKEN_TTL_DAYS,
  REFRESH_TOKEN_TTL_SECONDS: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60,
  REFRESH_TOKEN_TTL_MS: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  REFRESH_REUSE_GRACE_MS: 10 * 1000,
  OTP_SESSION_TTL_MS: 10 * 60 * 1000,
} as const;

export const LIMITS = {
  MAX_GROUP_MEMBERS: 50,
  MAX_CHAT_UPLOAD_BYTES: 12 * 1024 * 1024,
  MAX_CHAT_UPLOAD_COUNT: 5,
  MAX_PROFILE_UPLOAD_BYTES: 8 * 1024 * 1024,
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
  DEFAULT_MESSAGES_PER_ROOM: 50,
  MAX_CONNECTIONS_RETURNED: 100,
  CALL_RING_TIMEOUT_MS: 45_000,
  SHUTDOWN_CLOSE_TIMEOUT_MS: 3_000,
  PROCESS_FORCE_EXIT_MS: 10_000,
  DB_RETRY_DELAY_MS: 5_000,
  DB_SERVER_SELECTION_TIMEOUT_MS: 10_000,
  DB_MAX_POOL_SIZE: 20,
} as const;

export const MESSAGE_CONSTANTS = {
  DELETED_TEXT: "This message is deleted.",
} as const;

export const REDIS_NAMES = {
  SESSION: "session",
  ADAPTER_PUB: "adapter:pub",
  ADAPTER_SUB: "adapter:sub",
} as const;

export const REDIS_KEYS = {
  accessToken: (tokenHash: string): string => `auth:access:${tokenHash}`,
  refreshToken: (tokenHash: string): string => `auth:refresh:${tokenHash}`,
  tokenFamily: (family: string): string => `auth:family:${family}`,
  userTokenFamilies: (userId: string): string => `auth:user:${userId}:families`,
  userSockets: (userId: string): string => `presence:user:${userId}:sockets`,
  userLastSeen: (userId: string): string => `presence:user:${userId}:lastSeen`,
  legacyUserConnected: (userId: string): string => `userId${userId}`,
  activeCallByRoom: (roomId: string): string => `calls:active:${roomId}`,
} as const;

export const SOCKET_NAMESPACES = {
  CHAT: "/chat",
  CALLS: "/calls",
} as const;

export const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

export const CALL_USER_PROJECTION = "socket_id name profile mobile _id" as const;

export const S3_CONSTANTS = {
  METADATA_VALUE_MAX_LENGTH: 1024,
  SVG_MIME_TYPE: "image/svg+xml",
  PUBLIC_CACHE_CONTROL: "public, max-age=31536000, immutable",
  SIGNED_URL_TTL_SECONDS: 7 * 24 * 60 * 60,
  LIST_MAX_KEYS: 1000,
  LIST_DEFAULT_KEYS: 100,
  DEFAULT_TTL_SECONDS: 31_536_000,
} as const;
