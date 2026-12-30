import type { IRecordingAdapter } from "../adapters/recording.adapter.js";
import type { MeetspaceConfig } from "../config/meetspace.config.js";
import type { MediasoupManager } from "../core/mediasoup.manager.js";
import type { CallLifecycleService } from "../services/callLifecycle.service.js";
import type { ChatRateLimiterService } from "../services/chatRateLimiter.service.js";
import type { RoomRegistryService } from "../services/roomRegistry.service.js";
import type {
  MeetspaceAckCallback,
  MeetspaceLogger,
  MeetspaceNamespace,
  MeetspaceSocket,
  MeetspaceUserIdentity,
} from "../types/index.js";

export interface MeetspaceHandlerContext {
  namespace: MeetspaceNamespace;
  socket: MeetspaceSocket;
  user: MeetspaceUserIdentity;
  config: MeetspaceConfig;
  logger: MeetspaceLogger;
  mediasoup_manager: MediasoupManager;
  room_registry: RoomRegistryService;
  call_lifecycle: CallLifecycleService;
  chat_rate_limiter: ChatRateLimiterService;
  recording_adapter: IRecordingAdapter;
}

export const getUserInboxRoom = (user_id: string): string => `user:${user_id}`;

export const resolveUserIdentity = (socket: MeetspaceSocket): MeetspaceUserIdentity | null => {
  if (socket.data.user) {
    return socket.data.user;
  }

  const raw_user = socket.user;
  if (!raw_user) {
    return null;
  }

  const identity: MeetspaceUserIdentity = {
    user_id: raw_user._id.toString(),
    name: raw_user.name?.trim() || raw_user.mobile,
    mobile: raw_user.mobile,
    profile: raw_user.profile,
  };
  socket.data.user = identity;
  return identity;
};

export const sendSuccessAck = <T>(callback: MeetspaceAckCallback<T> | undefined, data: T): void => {
  if (typeof callback !== "function") return;
  callback({ success: true, data });
};

export const sendErrorAck = <T = never>(callback: MeetspaceAckCallback<T> | undefined, error: string, code?: string): void => {
  if (typeof callback !== "function") return;
  callback({ success: false, error, code });
};

export const formatErrorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

export const registerSafeHandler = (socket: MeetspaceSocket, logger: MeetspaceLogger, event_name: string, handler: (...args: unknown[]) => Promise<void> | void): void => {
  const untyped_socket = socket as unknown as {
    on: (name: string, listener: (...args: unknown[]) => void) => void;
  };

  untyped_socket.on(event_name, (...args: unknown[]) => {
    Promise.resolve(handler(...args)).catch((error: unknown) => {
      logger.error("meetspace", `Handler error on "${event_name}"`, error);
      const last_arg = args[args.length - 1];
      if (typeof last_arg === "function") {
        (last_arg as MeetspaceAckCallback)({
          success: false,
          error: formatErrorMessage(error, "Unexpected Meetspace error"),
          code: "INTERNAL_ERROR",
        });
      }
    });
  });
};
