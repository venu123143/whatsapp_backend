import { LIMITS } from "../constants/index.js";
import { callService } from "../services/call.service.js";
import type {
  CallEndReason,
  CallMediaStatePayload,
  CallsNamespace,
  CallSignalAnswerPayload,
  CallSignalCandidatePayload,
  CallSignalOfferPayload,
  CallSignalStopPayload,
  CallsSocket,
  ChatNamespace,
  SocketAckResponse,
} from "../types/index.js";
import { logger } from "../utils/logger.js";
import { on } from "./socketHandlers.js";

const ringTimeoutTimers = new Map<string, NodeJS.Timeout>();

const clearRingTimer = (roomId: string): void => {
  const existing = ringTimeoutTimers.get(roomId);
  if (existing) {
    clearTimeout(existing);
    ringTimeoutTimers.delete(roomId);
  }
};

export interface RegisterCallHandlersOptions {
  callsNamespace: CallsNamespace;
  chatNamespace?: ChatNamespace;
}

const emitCallLogToChat = (
  chatNamespace: ChatNamespace | undefined,
  roomId: string,
  payload: { callId: string; status: string; callDuration: number; endedAt: string }
): void => {
  if (!chatNamespace) return;
  chatNamespace.to(roomId).emit("call_log_updated", {
    roomId,
    callId: payload.callId,
    status: payload.status,
    callDuration: payload.callDuration,
    endedAt: payload.endedAt,
  });
};

export const registerCallHandlers = (
  socket: CallsSocket,
  options: RegisterCallHandlersOptions
): void => {
  const { callsNamespace, chatNamespace } = options;
  const user = socket.user;
  if (!user) {
    socket.disconnect(true);
    return;
  }

  const userId = user._id.toString();
  logger.info("calls", `Socket connected (${socket.id}) user=${userId}`);

  const finalizeAndNotify = async (
    roomId: string,
    reason: CallEndReason,
    callId?: string,
    endedByUserId?: string
  ) => {
    clearRingTimer(roomId);
    const finalized = await callService.finalizeWsCall({
      roomId,
      callId,
      endedByUserId,
      reason,
    });

    const endedAtIso = (finalized?.endedAt ?? new Date()).toISOString();
    const relayPayload = {
      from: roomId,
      callId: finalized?.call._id.toString() ?? callId ?? null,
      status: finalized?.status ?? null,
      callDuration: finalized?.callDuration ?? 0,
      endedAt: endedAtIso,
      endedBy: endedByUserId ?? null,
      endReason: finalized?.endReason ?? reason,
    };

    socket.to(roomId).emit("stop-call", relayPayload);

    if (finalized) {
      emitCallLogToChat(chatNamespace, roomId, {
        callId: finalized.call._id.toString(),
        status: finalized.status,
        callDuration: finalized.callDuration,
        endedAt: endedAtIso,
      });
    }

    return relayPayload;
  };

  on(socket, "join_room", (rawRooms: unknown, callback?: unknown) => {
    const rooms = Array.isArray(rawRooms)
      ? rawRooms.filter((r): r is string => typeof r === "string" && r.length > 0)
      : typeof rawRooms === "string" && rawRooms.length > 0
      ? [rawRooms]
      : [];

    if (rooms.length > 0) {
      socket.join(rooms);
    }
    if (typeof callback === "function") {
      (callback as (res: SocketAckResponse) => void)({
        success: true,
        message: "Room joined",
      });
    }
  });

  on(socket, "leave_room", (rawRoom: unknown, callback?: unknown) => {
    if (typeof rawRoom === "string" && rawRoom.length > 0) {
      socket.leave(rawRoom);
    }
    if (typeof callback === "function") {
      (callback as (res: SocketAckResponse) => void)({
        success: true,
        message: "Room left",
      });
    }
  });

  on(socket, "call-offer", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as CallSignalOfferPayload;
    if (!data?.to || !data?.offer) return;

    const callDoc = await callService.initiateWsCall({
      roomId: data.to,
      callerId: userId,
      callType: data.callType,
      title: data.title,
      isGroupCall: data.isGroupCall,
    });

    const callId = callDoc._id.toString();
    clearRingTimer(data.to);

    const timer = setTimeout(() => {
      void (async () => {
        const finalized = await callService.finalizeWsCall({
          callId,
          roomId: data.to,
          reason: "timeout",
        });
        if (finalized && finalized.status === "missed") {
          const endedAtIso = finalized.endedAt.toISOString();
          callsNamespace.to(data.to).emit("call-missed", {
            from: data.to,
            callId,
            endedAt: endedAtIso,
          });
          callsNamespace.to(data.to).emit("stop-call", {
            from: data.to,
            callId,
            status: finalized.status,
            callDuration: finalized.callDuration,
            endedAt: endedAtIso,
            endedBy: null,
            endReason: "timeout",
          });
          emitCallLogToChat(chatNamespace, data.to, {
            callId,
            status: finalized.status,
            callDuration: finalized.callDuration,
            endedAt: endedAtIso,
          });
        }
        ringTimeoutTimers.delete(data.to);
      })();
    }, LIMITS.CALL_RING_TIMEOUT_MS);
    timer.unref();
    ringTimeoutTimers.set(data.to, timer);

    socket.to(data.to).emit("call-offer", {
      offer: data.offer,
      from: data.to,
      callId,
      callType: callDoc.callType,
      isGroupCall: callDoc.isGroupCall,
      startedAt: callDoc.startedAt.toISOString(),
      caller: {
        _id: userId,
        name: user.name,
        mobile: user.mobile,
        profile: user.profile,
      },
    });

    if (typeof callback === "function") {
      (callback as (res: SocketAckResponse<{ callId: string; status: string }>) => void)({
        success: true,
        data: { callId, status: callDoc.status },
      });
    }
  });

  on(socket, "call-answer", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as CallSignalAnswerPayload;
    if (!data?.to || !data?.answer) return;

    clearRingTimer(data.to);
    const { callId, answeredAt } = await callService.markCallAnswered(
      data.to,
      userId,
      data.callId
    );
    const answeredAtIso = answeredAt.toISOString();

    socket.to(data.to).emit("call-answer", {
      answer: data.answer,
      from: data.to,
      callId,
      answeredAt: answeredAtIso,
      answeredBy: userId,
    });

    if (typeof callback === "function") {
      (
        callback as (
          res: SocketAckResponse<{ callId: string | null; answeredAt: string }>
        ) => void
      )({
        success: true,
        data: { callId, answeredAt: answeredAtIso },
      });
    }
  });

  on(socket, "ice-candidate-offer", (rawData: unknown) => {
    const data = rawData as CallSignalCandidatePayload;
    if (!data?.to || !data?.candidate) return;
    socket.to(data.to).emit("ice-candidate-offer", {
      candidate: data.candidate,
      from: data.to,
      callId: data.callId,
    });
  });

  on(socket, "ice-candidate-answer", (rawData: unknown) => {
    const data = rawData as CallSignalCandidatePayload;
    if (!data?.to || !data?.candidate) return;
    socket.to(data.to).emit("ice-candidate-answer", {
      candidate: data.candidate,
      from: data.to,
      callId: data.callId,
    });
  });

  on(socket, "stop-call", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as CallSignalStopPayload;
    if (!data?.to) return;

    const relayPayload = await finalizeAndNotify(
      data.to,
      data.reason ?? "completed",
      data.callId,
      userId
    );

    if (typeof callback === "function") {
      (
        callback as (
          res: SocketAckResponse<{
            callId: string | null;
            callDuration: number;
            status: string | null;
          }>
        ) => void
      )({
        success: true,
        data: {
          callId: relayPayload.callId,
          callDuration: relayPayload.callDuration,
          status: relayPayload.status,
        },
      });
    }
  });

  on(socket, "reject-call", async (rawData: unknown, callback?: unknown) => {
    const data = rawData as CallSignalStopPayload;
    if (!data?.to) return;

    const relayPayload = await finalizeAndNotify(
      data.to,
      "rejected",
      data.callId,
      userId
    );

    if (typeof callback === "function") {
      (
        callback as (
          res: SocketAckResponse<{ callId: string | null; status: string | null }>
        ) => void
      )({
        success: true,
        data: { callId: relayPayload.callId, status: relayPayload.status },
      });
    }
  });

  on(socket, "call-busy", (rawData: unknown) => {
    const data = rawData as { to: string; callId?: string };
    if (!data?.to) return;
    void finalizeAndNotify(data.to, "rejected", data.callId, userId);
    socket.to(data.to).emit("call-busy", {
      from: data.to,
      callId: data.callId,
      userId,
    });
  });

  on(socket, "call-media-state", (rawData: unknown) => {
    const data = rawData as CallMediaStatePayload;
    if (!data?.to) return;
    socket.to(data.to).emit("call-media-state", {
      ...data,
      from: data.to,
      userId,
    });
  });

  on(socket, "disconnecting", async () => {
    const finalizedCalls = await callService.finalizeActiveCallsForDisconnectedUser(userId);
    for (const finalized of finalizedCalls) {
      const roomId = finalized.call.roomId;
      if (!roomId) continue;
      clearRingTimer(roomId);
      const endedAtIso = finalized.endedAt.toISOString();

      socket.to(roomId).emit("stop-call", {
        from: roomId,
        callId: finalized.call._id.toString(),
        status: finalized.status,
        callDuration: finalized.callDuration,
        endedAt: endedAtIso,
        endedBy: userId,
        endReason: "disconnect",
      });

      emitCallLogToChat(chatNamespace, roomId, {
        callId: finalized.call._id.toString(),
        status: finalized.status,
        callDuration: finalized.callDuration,
        endedAt: endedAtIso,
      });
    }
    logger.info("calls", `Socket disconnected (${socket.id}) user=${userId}`);
  });
};
