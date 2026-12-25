import { env } from "../config/env.js";
import { isRedisShuttingDown } from "../config/redis.js";
import { REDIS_KEYS } from "../constants/index.js";
import { userRepository } from "../repositories/user.repository.js";
import type { UserPresenceState } from "../types/index.js";
import { logger } from "../utils/logger.js";
import { redisClient } from "./session.service.js";

const memorySockets = new Map<string, Set<string>>();
const memoryLastSeen = new Map<string, string>();

const isRedisReady = (): boolean => Boolean(redisClient?.isReady);

export const presenceService = {
  addConnection: async (userId: string, socketId: string): Promise<{ becameOnline: boolean }> => {
    const localSet = memorySockets.get(userId) ?? new Set<string>();
    const wasOnlineLocal = localSet.size > 0;
    localSet.add(socketId);
    memorySockets.set(userId, localSet);

    let becameOnline = !wasOnlineLocal;

    if (isRedisReady()) {
      try {
        const key = REDIS_KEYS.userSockets(userId);
        await redisClient.sAdd(key, socketId);
        const count = await redisClient.sCard(key);
        await redisClient.hSet(REDIS_KEYS.legacyUserConnected(userId), "connected", "true");
        becameOnline = count <= 1;
      } catch (error) {
        logger.warn("presence", `Redis addConnection fallback: ${(error as Error).message}`);
      }
    }

    if (becameOnline) {
      await userRepository.updatePresence(userId, true, null).catch((err: Error) => {
        logger.warn("presence", `Failed updating online status for ${userId}: ${err.message}`);
      });
    }

    return { becameOnline };
  },

  removeConnection: async (userId: string, socketId: string): Promise<{ becameOffline: boolean; lastSeen: string | null }> => {
    const localSet = memorySockets.get(userId);
    if (localSet) {
      localSet.delete(socketId);
      if (localSet.size === 0) memorySockets.delete(userId);
    }

    let remaining = localSet?.size ?? 0;

    if (!isRedisShuttingDown() && isRedisReady()) {
      try {
        const key = REDIS_KEYS.userSockets(userId);
        await redisClient.sRem(key, socketId);
        remaining = await redisClient.sCard(key);
        if (remaining === 0) {
          const nowIso = new Date().toISOString();
          await redisClient.set(REDIS_KEYS.userLastSeen(userId), nowIso);
          await redisClient.hSet(REDIS_KEYS.legacyUserConnected(userId), "connected", "false");
        }
      } catch (error) {
        if (!isRedisShuttingDown()) {
          logger.warn("presence", `Redis removeConnection fallback: ${(error as Error).message}`);
        }
      }
    }

    if (remaining === 0) {
      const lastSeenDate = new Date();
      const lastSeenIso = lastSeenDate.toISOString();
      memoryLastSeen.set(userId, lastSeenIso);
      await userRepository.updatePresence(userId, false, lastSeenDate).catch((err: Error) => {
        logger.warn("presence", `Failed updating offline status for ${userId}: ${err.message}`);
      });
      return { becameOffline: true, lastSeen: lastSeenIso };
    }

    return { becameOffline: false, lastSeen: null };
  },

  isUserOnline: async (userId: string): Promise<boolean> => {
    if (!userId) return false;
    if (isRedisReady()) {
      try {
        const count = await redisClient.sCard(REDIS_KEYS.userSockets(userId));
        if (count > 0) return true;
        const legacy = await redisClient.hGet(REDIS_KEYS.legacyUserConnected(userId), "connected");
        return legacy === "true";
      } catch {
        // fall through to memory map
      }
    }
    return (memorySockets.get(userId)?.size ?? 0) > 0;
  },

  /**
   * Batched presence lookup using a single Redis pipeline (0 DB calls, 1 round-trip).
   */
  getUsersOnlineMap: async (userIds: string[]): Promise<Map<string, boolean>> => {
    const result = new Map<string, boolean>();
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    if (uniqueIds.length === 0) return result;

    if (!isRedisShuttingDown() && isRedisReady()) {
      try {
        const multi = redisClient.multi();
        for (const id of uniqueIds) {
          multi.sCard(REDIS_KEYS.userSockets(id));
          multi.hGet(REDIS_KEYS.legacyUserConnected(id), "connected");
        }
        const replies = await multi.exec();
        for (let i = 0; i < uniqueIds.length; i++) {
          const count = Number(replies[i * 2] ?? 0);
          const legacy = replies[i * 2 + 1];
          result.set(uniqueIds[i], count > 0 || String(legacy) === "true");
        }
        return result;
      } catch {
        // fall through to memory map
      }
    }

    for (const id of uniqueIds) {
      result.set(id, (memorySockets.get(id)?.size ?? 0) > 0);
    }
    return result;
  },

  getUserPresence: async (userId: string): Promise<UserPresenceState> => {
    const isOnline = await presenceService.isUserOnline(userId);
    if (isOnline) {
      return { userId, isOnline: true, lastSeen: null };
    }

    let lastSeen: string | null = memoryLastSeen.get(userId) ?? null;
    if (!lastSeen && isRedisReady()) {
      try {
        lastSeen = (await redisClient.get(REDIS_KEYS.userLastSeen(userId))) ?? null;
      } catch {
        lastSeen = null;
      }
    }

    if (!lastSeen && env.databaseUrl) {
      const user = await userRepository.findById(userId).catch(() => null);
      if (user?.lastSeen) {
        lastSeen = new Date(user.lastSeen).toISOString();
      }
    }

    return { userId, isOnline: false, lastSeen };
  },
};
