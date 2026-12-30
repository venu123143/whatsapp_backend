import { CallHandler } from "../handlers/call.handler.js";
import { InCallChatHandler } from "../handlers/inCallChat.handler.js";
import { MediaHandler } from "../handlers/media.handler.js";
import { RoomHandler } from "../handlers/room.handler.js";
import { ScreenShareHandler } from "../handlers/screenShare.handler.js";
import type { IRecordingAdapter } from "../adapters/recording.adapter.js";
import type { MeetspaceConfig } from "../config/meetspace.config.js";
import type { MediasoupManager } from "../core/mediasoup.manager.js";
import type { CallLifecycleService } from "../services/callLifecycle.service.js";
import type { ChatRateLimiterService } from "../services/chatRateLimiter.service.js";
import type { RoomRegistryService } from "../services/roomRegistry.service.js";
import type { MeetspaceLogger, MeetspaceNamespace, MeetspaceSocket } from "../types/index.js";
import {
  getUserInboxRoom,
  resolveUserIdentity,
  type MeetspaceHandlerContext,
} from "./socketHelpers.js";

export interface AttachMeetspaceNamespaceOptions {
  namespace: MeetspaceNamespace;
  config: MeetspaceConfig;
  logger: MeetspaceLogger;
  mediasoup_manager: MediasoupManager;
  room_registry: RoomRegistryService;
  call_lifecycle: CallLifecycleService;
  chat_rate_limiter: ChatRateLimiterService;
  recording_adapter: IRecordingAdapter;
}

const handleDisconnect = async (context: MeetspaceHandlerContext, room_handler: RoomHandler): Promise<void> => {
  const { socket, user, logger, room_registry, chat_rate_limiter, call_lifecycle, namespace } = context;

  const joined_room_ids = room_registry.getPeerRoomIds(socket.id);
  for (const room_id of joined_room_ids) {
    await room_handler.leaveRoom(room_id);
  }

  chat_rate_limiter.remove(socket.id);

  // Only finalize dangling calls if the user has no other active Meetspace sockets.
  const remaining_sockets = await namespace.in(getUserInboxRoom(user.user_id)).fetchSockets();
  const has_other_connection = remaining_sockets.some((item) => item.id !== socket.id);
  if (!has_other_connection) {
    const active_calls = await call_lifecycle.findActiveCallsForUser(user.user_id);
    for (const active_call of active_calls) {
      if (room_registry.hasRoom(active_call.room_id)) continue;
      const finalized = await call_lifecycle.finalizeCall({
        call_id: active_call.call_id,
        room_id: active_call.room_id,
        ended_by: user.user_id,
        reason: "disconnect",
      });
      if (finalized) {
        namespace.to(active_call.room_id).emit("call:ended", {
          room_id: active_call.room_id,
          call_id: finalized.record.call_id,
          status: finalized.record.status,
          duration_seconds: finalized.record.duration_seconds,
          ended_at: finalized.notification.ended_at,
          ended_by: user.user_id,
          end_reason: "disconnect",
        });
      }
    }
  }

  logger.info("meetspace", `Socket disconnected (${socket.id}) user=${user.user_id}`);
};

export const attachMeetspaceNamespace = (options: AttachMeetspaceNamespaceOptions): void => {
  const { namespace, logger } = options;

  namespace.on("connection", (raw_socket) => {
    const socket = raw_socket as MeetspaceSocket;
    const user = resolveUserIdentity(socket);
    if (!user) {
      socket.disconnect(true);
      return;
    }

    const context: MeetspaceHandlerContext = {
      ...options,
      socket,
      user,
    };

    void socket.join(getUserInboxRoom(user.user_id));
    logger.info("meetspace", `Socket connected (${socket.id}) user=${user.user_id}`);

    const room_handler = new RoomHandler(context);
    const call_handler = new CallHandler(context);
    const media_handler = new MediaHandler(context);
    const screen_share_handler = new ScreenShareHandler(context, media_handler);
    const chat_handler = new InCallChatHandler(context);

    const handlers = [
      room_handler,
      call_handler,
      media_handler,
      screen_share_handler,
      chat_handler,
    ];
    for (const handler of handlers) {
      handler.register();
    }

    socket.on("disconnect", () => {
      void handleDisconnect(context, room_handler).catch((error: unknown) => {
        logger.error("meetspace", `Disconnect cleanup failed (${socket.id})`, error);
      });
    });
  });
};
