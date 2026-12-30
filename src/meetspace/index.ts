import type { Server, Socket } from "socket.io";
import type { ICallPersistenceAdapter } from "./adapters/callPersistence.adapter.js";
import { MongoCallPersistenceAdapter } from "./adapters/mongoCallPersistence.adapter.js";
import { NoopRecordingAdapter, type IRecordingAdapter } from "./adapters/recording.adapter.js";
import { loadMeetspaceConfig, type MeetspaceConfig } from "./config/meetspace.config.js";
import { MEETSPACE_NAMESPACE } from "./constants/meetspace.constants.js";
import { MediasoupManager } from "./core/mediasoup.manager.js";
import { CallLifecycleService } from "./services/callLifecycle.service.js";
import { ChatRateLimiterService } from "./services/chatRateLimiter.service.js";
import { RoomRegistryService } from "./services/roomRegistry.service.js";
import { attachMeetspaceNamespace } from "./socket/meetspace.namespace.js";
import type { CallLogNotification, MeetspaceLogger, MeetspaceNamespace } from "./types/index.js";

export type MeetspaceAuthMiddleware = (socket: Socket, next: (err?: Error) => void) => void;

export interface MeetspaceModuleOptions {
  io: Server;
  auth_middleware?: MeetspaceAuthMiddleware;
  logger?: MeetspaceLogger;
  config?: Partial<MeetspaceConfig>;
  persistence_adapter?: ICallPersistenceAdapter;
  recording_adapter?: IRecordingAdapter;
  onCallUpdated?: (notification: CallLogNotification) => void;
}

export interface MeetspaceModule {
  readonly namespace: MeetspaceNamespace;
  initialize: () => Promise<void>;
  shutdown: () => Promise<void>;
  isHealthy: () => boolean;
}

const default_logger: MeetspaceLogger = {
  info: (scope, message) => console.log(`[${scope}] ${message}`),
  warn: (scope, message) => console.warn(`[${scope}] ${message}`),
  error: (scope, message, error) => console.error(`[${scope}] ${message}`, error ?? ""),
};

/**
 * Self-contained Meetspace SFU & WhatsApp-style calling module factory.
 * Attaches to its own `/meetspace` Socket.IO namespace with zero tight coupling
 * to chat, legacy calls, or recording internals.
 */
export const createMeetspaceModule = (options: MeetspaceModuleOptions): MeetspaceModule => {
  const base_config = loadMeetspaceConfig();
  const config: MeetspaceConfig = { ...base_config, ...options.config };
  const logger = options.logger ?? default_logger;
  const persistence_adapter = options.persistence_adapter ?? new MongoCallPersistenceAdapter();
  const recording_adapter = options.recording_adapter ?? new NoopRecordingAdapter();

  const mediasoup_manager = new MediasoupManager(config, logger);
  const room_registry = new RoomRegistryService();
  const chat_rate_limiter = new ChatRateLimiterService();
  const call_lifecycle = new CallLifecycleService(
    persistence_adapter,
    logger,
    config.ring_timeout_ms,
    options.onCallUpdated
  );

  const namespace = options.io.of(MEETSPACE_NAMESPACE) as MeetspaceNamespace;

  if (options.auth_middleware) {
    namespace.use(options.auth_middleware);
  }

  attachMeetspaceNamespace({
    namespace,
    config,
    logger,
    mediasoup_manager,
    room_registry,
    call_lifecycle,
    chat_rate_limiter,
    recording_adapter,
  });

  const initialize = async (): Promise<void> => {
    if (!config.enabled) {
      logger.warn("meetspace", "Meetspace module is disabled via MEETSPACE_ENABLED=false");
      return;
    }
    await mediasoup_manager.initialize();
  };

  const shutdown = async (): Promise<void> => {
    call_lifecycle.clearAllTimers();
    room_registry.closeAllRooms();
    chat_rate_limiter.clear();
    await mediasoup_manager.close();
  };

  const isHealthy = (): boolean => !config.enabled || mediasoup_manager.isReady();

  return {
    namespace,
    initialize,
    shutdown,
    isHealthy,
  };
};

export * from "./types/index.js";
export * from "./constants/meetspace.constants.js";
export * from "./adapters/recording.adapter.js";
export * from "./adapters/callPersistence.adapter.js";
export * from "./adapters/mongoCallPersistence.adapter.js";
