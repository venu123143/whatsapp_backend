import { Types } from "mongoose";
import { AUTH_CONSTANTS, REDIS_KEYS } from "../constants/index.js";
import { userRepository } from "../repositories/user.repository.js";
import type { IUser, IUserDocument } from "../types/index.js";
import { tryToObjectId } from "../utils/MongoUtility.js";
import { redisClient } from "./session.service.js";

type CachedUserRecord = Omit<IUser, "_id" | "chat" | "lastMessage"> & {
  _id: string;
  lastMessage: string | null;
};

const toCachedRecord = (user: IUser | IUserDocument): CachedUserRecord => ({
  _id: user._id.toString(),
  name: user.name,
  socket_id: user.socket_id,
  about: user.about,
  mobile: user.mobile,
  profile: user.profile,
  unreadCount: user.unreadCount ?? 0,
  lastMessage: user.lastMessage ? user.lastMessage.toString() : null,
  loginType: user.loginType,
  status: user.status,
  online_status: user.online_status ?? false,
  lastSeen: user.lastSeen ?? null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

export const hydrateCachedUser = (raw: string | null | undefined): IUserDocument | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedUserRecord;
    const oid = tryToObjectId(parsed._id);
    if (!oid) return null;
    return {
      ...parsed,
      _id: oid,
      lastMessage: parsed.lastMessage ? tryToObjectId(parsed.lastMessage) : null,
      chat: [],
    } as unknown as IUserDocument;
  } catch {
    return null;
  }
};

export const userCacheService = {
  set: async (user: IUser | IUserDocument): Promise<void> => {
    if (!redisClient?.isReady) return;
    const key = REDIS_KEYS.cachedUser(user._id.toString());
    await redisClient
      .set(key, JSON.stringify(toCachedRecord(user)), { EX: AUTH_CONSTANTS.USER_CACHE_TTL_SECONDS })
      .catch(() => undefined);
  },

  invalidate: async (userId: string): Promise<void> => {
    if (!redisClient?.isReady) return;
    await redisClient.del(REDIS_KEYS.cachedUser(userId)).catch(() => undefined);
  },

  loadAndCache: async (userId: string): Promise<IUserDocument | null> => {
    const leanUser = await userRepository.findLeanById(userId);
    if (!leanUser) return null;
    void userCacheService.set(leanUser);
    return { ...leanUser, chat: [] } as unknown as IUserDocument;
  },
};
