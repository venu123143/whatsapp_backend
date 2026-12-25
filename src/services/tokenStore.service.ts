import { AUTH_CONSTANTS, HTTP_STATUS, REDIS_KEYS } from "../constants/index.js";
import type { StoredAccessToken, StoredRefreshToken } from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { logger } from "../utils/logger.js";
import { redisClient } from "./session.service.js";

export type ClaimRefreshStatus =
  | "CLAIMED"
  | "MISSING"
  | "REVOKED"
  | "EXPIRED"
  | "CONCURRENT"
  | "REUSED";

export interface ClaimRefreshResult {
  status: ClaimRefreshStatus;
  record: StoredRefreshToken | null;
}

const ACCESS_PREFIX = "a:";
const REFRESH_PREFIX = "r:";

/**
 * Atomic Lua script: claims an unused, unrevoked, unexpired refresh token
 * and distinguishes concurrent multi-tab rotation from genuine token replay.
 */
const CLAIM_REFRESH_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return {"MISSING", ""}
end

local data = cjson.decode(raw)
local nowMs = tonumber(ARGV[1])
local graceMs = tonumber(ARGV[2])

if data.revokedAt ~= nil and data.revokedAt ~= cjson.null then
  return {"REVOKED", raw}
end

if data.expiresAt ~= nil and tonumber(data.expiresAt) <= nowMs then
  return {"EXPIRED", raw}
end

if data.usedAt ~= nil and data.usedAt ~= cjson.null then
  local elapsed = nowMs - tonumber(data.usedAt)
  if elapsed <= graceMs then
    return {"CONCURRENT", raw}
  end
  return {"REUSED", raw}
end

data.usedAt = nowMs
local updated = cjson.encode(data)
local ttl = redis.call("PTTL", KEYS[1])
if ttl > 0 then
  redis.call("SET", KEYS[1], updated, "PX", ttl)
else
  redis.call("SET", KEYS[1], updated, "EX", tonumber(ARGV[3]))
end
return {"CLAIMED", updated}
`;

const assertRedisReady = (): void => {
  if (!redisClient?.isReady) {
    logger.error("tokenStore", "Redis is not ready for token operation");
    throw new FancyError("Authentication store is temporarily unavailable, please try again", HTTP_STATUS.SERVICE_UNAVAILABLE, "SESSION_STORE_UNAVAILABLE");
  }
};

export const tokenStoreService = {
  saveAccessToken: async (tokenHash: string, record: StoredAccessToken, ttlSeconds: number = AUTH_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS): Promise<void> => {
    assertRedisReady();
    const familyKey = REDIS_KEYS.tokenFamily(record.family);
    const userFamiliesKey = REDIS_KEYS.userTokenFamilies(record.userId);

    const multi = redisClient.multi();
    multi.set(REDIS_KEYS.accessToken(tokenHash), JSON.stringify(record), {
      EX: ttlSeconds,
    });
    multi.sAdd(familyKey, `${ACCESS_PREFIX}${tokenHash}`);
    multi.expire(familyKey, AUTH_CONSTANTS.REFRESH_TOKEN_TTL_SECONDS);
    multi.sAdd(userFamiliesKey, record.family);
    multi.expire(userFamiliesKey, AUTH_CONSTANTS.REFRESH_TOKEN_TTL_SECONDS);
    await multi.exec();
  },

  getAccessTokenAndCachedUser: async (tokenHash: string, userId: string): Promise<{ accessToken: StoredAccessToken | null; cachedUserRaw: string | null }> => {
    assertRedisReady();
    const [rawToken, cachedUserRaw] = await redisClient.mGet([
      REDIS_KEYS.accessToken(tokenHash),
      REDIS_KEYS.cachedUser(userId),
    ]);
    if (!rawToken) return { accessToken: null, cachedUserRaw };
    try {
      const parsed = JSON.parse(rawToken) as StoredAccessToken;
      if (parsed.expiresAt <= Date.now()) {
        await redisClient.del(REDIS_KEYS.accessToken(tokenHash));
        return { accessToken: null, cachedUserRaw };
      }
      return { accessToken: parsed, cachedUserRaw };
    } catch {
      return { accessToken: null, cachedUserRaw };
    }
  },

  getAccessToken: async (tokenHash: string): Promise<StoredAccessToken | null> => {
    assertRedisReady();
    const raw = await redisClient.get(REDIS_KEYS.accessToken(tokenHash));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as StoredAccessToken;
      if (parsed.expiresAt <= Date.now()) {
        await redisClient.del(REDIS_KEYS.accessToken(tokenHash));
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  },

  deleteAccessToken: async (tokenHash: string): Promise<void> => {
    assertRedisReady();
    await redisClient.del(REDIS_KEYS.accessToken(tokenHash));
  },

  saveRefreshToken: async (tokenHash: string, record: StoredRefreshToken, ttlSeconds: number = AUTH_CONSTANTS.REFRESH_TOKEN_TTL_SECONDS): Promise<void> => {
    assertRedisReady();
    const familyKey = REDIS_KEYS.tokenFamily(record.family);
    const userFamiliesKey = REDIS_KEYS.userTokenFamilies(record.userId);

    const multi = redisClient.multi();
    multi.set(REDIS_KEYS.refreshToken(tokenHash), JSON.stringify(record), {
      EX: ttlSeconds,
    });
    multi.sAdd(familyKey, `${REFRESH_PREFIX}${tokenHash}`);
    multi.expire(familyKey, ttlSeconds);
    multi.sAdd(userFamiliesKey, record.family);
    multi.expire(userFamiliesKey, ttlSeconds);
    await multi.exec();
  },

  getRefreshToken: async (tokenHash: string): Promise<StoredRefreshToken | null> => {
    assertRedisReady();
    const raw = await redisClient.get(REDIS_KEYS.refreshToken(tokenHash));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredRefreshToken;
    } catch {
      return null;
    }
  },

  claimRefreshTokenForRotation: async (tokenHash: string): Promise<ClaimRefreshResult> => {
    assertRedisReady();
    const key = REDIS_KEYS.refreshToken(tokenHash);
    const result = (await redisClient.eval(CLAIM_REFRESH_LUA, {
      keys: [key],
      arguments: [
        String(Date.now()),
        String(AUTH_CONSTANTS.REFRESH_REUSE_GRACE_MS),
        String(AUTH_CONSTANTS.REFRESH_TOKEN_TTL_SECONDS),
      ],
    })) as [ClaimRefreshStatus, string];

    const [status, raw] = result;
    if (!raw) return { status, record: null };

    try {
      return { status, record: JSON.parse(raw) as StoredRefreshToken };
    } catch {
      return { status: "MISSING", record: null };
    }
  },

  setRefreshReplacedBy: async (tokenHash: string, replacedByHash: string): Promise<void> => {
    assertRedisReady();
    const key = REDIS_KEYS.refreshToken(tokenHash);
    const raw = await redisClient.get(key);
    if (!raw) return;

    const pttl = await redisClient.pTTL(key);
    const record = JSON.parse(raw) as StoredRefreshToken;
    record.replacedByHash = replacedByHash;

    if (pttl > 0) {
      await redisClient.set(key, JSON.stringify(record), { PX: pttl });
    }
  },

  revokeRefreshToken: async (tokenHash: string): Promise<string | null> => {
    assertRedisReady();
    const record = await tokenStoreService.getRefreshToken(tokenHash);
    await redisClient.del(REDIS_KEYS.refreshToken(tokenHash));
    return record?.family ?? null;
  },

  revokeFamily: async (family: string, userId?: string): Promise<void> => {
    assertRedisReady();
    const familyKey = REDIS_KEYS.tokenFamily(family);
    const members = await redisClient.sMembers(familyKey);

    const multi = redisClient.multi();
    for (const member of members) {
      if (member.startsWith(ACCESS_PREFIX)) {
        multi.del(REDIS_KEYS.accessToken(member.slice(ACCESS_PREFIX.length)));
      } else if (member.startsWith(REFRESH_PREFIX)) {
        multi.del(REDIS_KEYS.refreshToken(member.slice(REFRESH_PREFIX.length)));
      }
    }
    multi.del(familyKey);
    if (userId) {
      multi.sRem(REDIS_KEYS.userTokenFamilies(userId), family);
    }
    await multi.exec();
  },

  revokeAllForUser: async (userId: string): Promise<void> => {
    assertRedisReady();
    const userFamiliesKey = REDIS_KEYS.userTokenFamilies(userId);
    const families = await redisClient.sMembers(userFamiliesKey);

    for (const family of families) {
      await tokenStoreService.revokeFamily(family);
    }
    await redisClient.del(userFamiliesKey);
  },
};
