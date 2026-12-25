import { v4 as uuidv4 } from "uuid";
import { HTTP_STATUS, REDIS_KEYS } from "../constants/index.js";
import { callRepository } from "../repositories/call.repository.js";
import { connectionRepository } from "../repositories/connection.repository.js";
import type {
  ActiveCallSession,
  CallEndReason,
  CallStatus,
  CallType,
  CallTypeInput,
  CreateCallDto,
  FinalizedCallResult,
  FinalizeWsCallInput,
  ICallDocument,
  InitiateWsCallInput,
  PaginatedResult,
  PaginationQuery,
  UpdateCallDto,
} from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { logger } from "../utils/logger.js";
import { assertValidObjectId, tryToObjectId } from "../utils/MongoUtility.js";
import { redisClient } from "./session.service.js";

const activeCallSessionsByRoom = new Map<string, ActiveCallSession>();
const activeCallIdsByUser = new Map<string, Set<string>>();

const normalizeCallType = (input?: CallTypeInput): CallType => {
  if (input === "audio" || input === "audio_call") return "audio_call";
  return "video_call";
};

const isRedisReady = (): boolean => Boolean(redisClient?.isReady);

const trackUserActiveRoom = (userId: string, roomId: string): void => {
  const existing = activeCallIdsByUser.get(userId) ?? new Set<string>();
  existing.add(roomId);
  activeCallIdsByUser.set(userId, existing);
};

const untrackRoomUsers = (roomId: string): void => {
  for (const [userId, rooms] of activeCallIdsByUser.entries()) {
    rooms.delete(roomId);
    if (rooms.size === 0) activeCallIdsByUser.delete(userId);
  }
};

const persistSessionCache = async (session: ActiveCallSession): Promise<void> => {
  activeCallSessionsByRoom.set(session.roomId, session);
  session.participantIds.forEach((userId) => trackUserActiveRoom(userId, session.roomId));

  if (isRedisReady()) {
    try {
      await redisClient.set(
        REDIS_KEYS.activeCallByRoom(session.roomId),
        JSON.stringify(session),
        { EX: 60 * 60 * 6 }
      );
    } catch (error) {
      logger.warn("calls", `Redis session cache write failed: ${(error as Error).message}`);
    }
  }
};

const clearSessionCache = async (roomId: string): Promise<void> => {
  activeCallSessionsByRoom.delete(roomId);
  untrackRoomUsers(roomId);

  if (isRedisReady()) {
    try {
      await redisClient.del(REDIS_KEYS.activeCallByRoom(roomId));
    } catch (error) {
      logger.warn("calls", `Redis session cache delete failed: ${(error as Error).message}`);
    }
  }
};

const readActiveSession = async (roomId: string): Promise<ActiveCallSession | null> => {
  const local = activeCallSessionsByRoom.get(roomId);
  if (local) return local;

  if (isRedisReady()) {
    try {
      const raw = await redisClient.get(REDIS_KEYS.activeCallByRoom(roomId));
      if (raw) {
        const parsed = JSON.parse(raw) as ActiveCallSession;
        activeCallSessionsByRoom.set(roomId, parsed);
        return parsed;
      }
    } catch {
      // fall through
    }
  }
  return null;
};

const computeCallDurationSeconds = (answeredAt: Date | null | undefined, endedAt: Date): number => {
  if (!answeredAt) return 0;
  return Math.max(0, Math.round((endedAt.getTime() - answeredAt.getTime()) / 1000));
};

const resolveFinalStatus = (
  hasBeenAnswered: boolean,
  reason: CallEndReason,
  explicitStatus?: CallStatus
): CallStatus => {
  if (explicitStatus) return explicitStatus;
  if (hasBeenAnswered) return "completed";
  if (reason === "rejected") return "rejected";
  if (reason === "cancelled") return "cancelled";
  if (reason === "missed" || reason === "timeout") return "missed";
  if (reason === "error") return "failed";
  return "missed";
};

export const callService = {
  normalizeCallType,

  // --- REST Call Room Flows ---

  createRoomCall: (creatorId: string, dto: CreateCallDto): Promise<ICallDocument> =>
    callRepository.create({
      socketId: uuidv4(),
      roomId: dto.roomId,
      title: dto.title?.trim(),
      callType: normalizeCallType(dto.callType),
      status: "live",
      createdBy: creatorId,
      receivers: dto.receivers ?? [],
      joinedUsers: [creatorId],
      isGroupCall: Boolean(dto.isGroupCall),
      startedAt: new Date(),
      pin: dto.pin,
    }),

  getCallsHistory: async (
    userId: string,
    pagination: PaginationQuery
  ): Promise<PaginatedResult<ICallDocument>> => {
    const { items, total } = await callRepository.findHistoryForUser(userId, pagination);
    return {
      items,
      page: pagination.page,
      limit: pagination.limit,
      total,
      hasMore: pagination.skip + items.length < total,
    };
  },

  getLiveCalls: async (
    statusQuery: CallStatus | undefined,
    pagination: PaginationQuery
  ): Promise<PaginatedResult<ICallDocument>> => {
    const statuses: CallStatus[] = statusQuery ? [statusQuery] : ["live", "ringing"];
    const { items, total } = await callRepository.findByStatus(statuses, pagination);
    return {
      items,
      page: pagination.page,
      limit: pagination.limit,
      total,
      hasMore: pagination.skip + items.length < total,
    };
  },

  updateCallRecord: async (callId: string, dto: UpdateCallDto): Promise<ICallDocument> => {
    const validId = assertValidObjectId(callId, "call ID");
    const existing = await callRepository.findById(validId);
    if (!existing) {
      throw new FancyError("Call not found.", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    }

    const isEnding =
      dto.status !== undefined &&
      ["completed", "missed", "rejected", "cancelled", "failed"].includes(dto.status);
    const endedAt = isEnding ? existing.endedAt ?? new Date() : undefined;
    const computedDuration =
      dto.callDuration !== undefined
        ? dto.callDuration
        : isEnding && existing.answeredAt && endedAt
        ? computeCallDurationSeconds(existing.answeredAt, endedAt)
        : undefined;

    const updated = await callRepository.updateById(validId, {
      status: dto.status,
      callDuration: computedDuration,
      endedAt,
      endReason: dto.endReason ?? (isEnding ? "completed" : undefined),
      addJoinedUserId: dto.userId,
    });

    if (!updated) {
      throw new FancyError("Call not found.", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
    }
    return updated;
  },

  // --- WebSocket Call Lifecycle Persistence ---

  initiateWsCall: async (input: InitiateWsCallInput): Promise<ICallDocument> => {
    const previousActive = await readActiveSession(input.roomId);
    if (previousActive) {
      await callService.finalizeWsCall({
        callId: previousActive.callId,
        roomId: input.roomId,
        reason: "cancelled",
      });
    }

    let receivers: string[] = input.receivers ?? [];
    let isGroupCall = Boolean(input.isGroupCall);

    const connection = await connectionRepository.findByRoomId(input.roomId);
    if (connection) {
      isGroupCall = connection.conn_type === "group";
      if (receivers.length === 0) {
        receivers = connection.users
          .map((id) => id.toString())
          .filter((id) => id !== input.callerId);
      }
    }

    const startedAt = new Date();
    const callType = normalizeCallType(input.callType);

    const callDoc = await callRepository.create({
      socketId: uuidv4(),
      roomId: input.roomId,
      title: input.title?.trim() || (connection?.conn_name ?? undefined),
      callType,
      status: "ringing",
      createdBy: input.callerId,
      receivers,
      joinedUsers: [input.callerId],
      isGroupCall,
      startedAt,
    });

    await persistSessionCache({
      callId: callDoc._id.toString(),
      roomId: input.roomId,
      callerId: input.callerId,
      callType,
      isGroupCall,
      startedAt: startedAt.toISOString(),
      answeredAt: null,
      participantIds: Array.from(new Set([input.callerId, ...receivers])),
    });

    logger.info("calls", `WS call created (${callDoc._id.toString()}) room=${input.roomId}`);
    return callDoc;
  },

  markCallAnswered: async (
    roomId: string,
    answeredByUserId: string,
    callId?: string
  ): Promise<{ callId: string | null; answeredAt: Date }> => {
    const answeredAt = new Date();
    const session = await readActiveSession(roomId);
    const resolvedCallId = callId ?? session?.callId ?? null;

    let dbCall: ICallDocument | null = null;
    if (resolvedCallId && tryToObjectId(resolvedCallId)) {
      dbCall = await callRepository.updateById(resolvedCallId, {
        status: "live",
        answeredAt,
        addJoinedUserId: answeredByUserId,
      });
    } else {
      const found = await callRepository.findActiveByRoomId(roomId);
      if (found) {
        dbCall = await callRepository.updateById(found._id, {
          status: "live",
          answeredAt,
          addJoinedUserId: answeredByUserId,
        });
      }
    }

    const finalCallId = dbCall?._id.toString() ?? resolvedCallId;
    if (session && finalCallId) {
      await persistSessionCache({
        ...session,
        callId: finalCallId,
        answeredAt: answeredAt.toISOString(),
        participantIds: Array.from(new Set([...session.participantIds, answeredByUserId])),
      });
    }

    if (finalCallId) {
      logger.info("calls", `WS call answered (${finalCallId}) room=${roomId}`);
    }
    return { callId: finalCallId, answeredAt };
  },

  finalizeWsCall: async (input: FinalizeWsCallInput): Promise<FinalizedCallResult | null> => {
    const endedAt = new Date();
    const session = input.roomId ? await readActiveSession(input.roomId) : null;
    const targetCallId = input.callId ?? session?.callId;

    let existing: ICallDocument | null = null;
    if (targetCallId && tryToObjectId(targetCallId)) {
      existing = await callRepository.findById(targetCallId);
    } else if (input.roomId) {
      existing = await callRepository.findActiveByRoomId(input.roomId);
    }

    if (input.roomId) {
      await clearSessionCache(input.roomId);
    } else if (existing?.roomId) {
      await clearSessionCache(existing.roomId);
    }

    if (!existing) return null;

    if (["completed", "missed", "rejected", "cancelled", "failed"].includes(existing.status)) {
      return {
        call: existing,
        status: existing.status,
        callDuration: existing.callDuration,
        endedAt: existing.endedAt ?? endedAt,
        endReason: existing.endReason ?? input.reason,
      };
    }

    const answeredAt = existing.answeredAt ?? (session?.answeredAt ? new Date(session.answeredAt) : null);
    const callDuration = computeCallDurationSeconds(answeredAt, endedAt);

    let resolvedReason = input.reason;
    if (!answeredAt && input.reason === "completed") {
      resolvedReason =
        input.endedByUserId && input.endedByUserId === existing.createdBy.toString()
          ? "cancelled"
          : "rejected";
    }

    const finalStatus = resolveFinalStatus(Boolean(answeredAt), resolvedReason, input.explicitStatus);
    const validEndedBy = input.endedByUserId ? tryToObjectId(input.endedByUserId) : null;

    const updated = await callRepository.updateById(existing._id, {
      status: finalStatus,
      callDuration,
      answeredAt,
      endedAt,
      endedBy: validEndedBy,
      endReason: resolvedReason,
    });

    if (!updated) return null;

    logger.info(
      "calls",
      `WS call finalized (${updated._id.toString()}) status=${finalStatus} duration=${callDuration}s reason=${resolvedReason}`
    );

    return {
      call: updated,
      status: finalStatus,
      callDuration,
      endedAt,
      endReason: resolvedReason,
    };
  },

  finalizeActiveCallsForDisconnectedUser: async (
    userId: string
  ): Promise<FinalizedCallResult[]> => {
    const rooms = Array.from(activeCallIdsByUser.get(userId) ?? []);
    const dbActiveCalls = await callRepository.findActiveForUser(userId);
    const roomSet = new Set<string>(rooms);

    for (const call of dbActiveCalls) {
      if (call.roomId) roomSet.add(call.roomId);
    }

    const results: FinalizedCallResult[] = [];
    for (const roomId of roomSet) {
      const finalized = await callService.finalizeWsCall({
        roomId,
        endedByUserId: userId,
        reason: "disconnect",
      });
      if (finalized) results.push(finalized);
    }

    return results;
  },

  getActiveSessionForRoom: (roomId: string): Promise<ActiveCallSession | null> =>
    readActiveSession(roomId),
};
