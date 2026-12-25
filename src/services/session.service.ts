import session from "express-session";
import { RedisStore } from "connect-redis";
import { env } from "../config/env.js";
import {
  connectRedisClient,
  createRedisClient,
  logMemoryUsage,
  type RedisClient,
} from "../config/redis.js";
import { AUTH_CONSTANTS, HTTP_STATUS, REDIS_NAMES } from "../constants/index.js";
import type { OtpSessionData } from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { logger } from "../utils/logger.js";

export const redisClient: RedisClient = createRedisClient(REDIS_NAMES.SESSION, env.redisUrl, {
  failFastWhenOffline: true,
});

export const connectSessionStore = async (): Promise<boolean> => {
  const connected = await connectRedisClient(REDIS_NAMES.SESSION, redisClient);
  if (connected) {
    await logMemoryUsage(REDIS_NAMES.SESSION, redisClient);
  }
  return connected;
};

const store = new RedisStore({ client: redisClient });

export const sessionMiddleware = session({
  name: AUTH_CONSTANTS.SESSION_COOKIE_NAME,
  store,
  resave: false,
  saveUninitialized: false,
  secret: env.sessionSecret,
  cookie: {
    sameSite: env.isProduction ? "none" : "lax",
    secure: env.isProduction,
    httpOnly: true,
    maxAge: AUTH_CONSTANTS.OTP_SESSION_TTL_MS,
  },
});

const storeUnavailable = (operation: string, error: unknown): FancyError => {
  const message = error instanceof Error ? error.message : String(error);
  logger.error("session", `${operation} failed: ${message}`);
  return new FancyError(
    "Session store is temporarily unavailable, please try again",
    HTTP_STATUS.SERVICE_UNAVAILABLE,
    "SESSION_STORE_UNAVAILABLE"
  );
};

export interface StoredOtpSession {
  userDetails?: OtpSessionData;
  [key: string]: unknown;
}

export const getSession = (sessionId: string): Promise<StoredOtpSession | null> =>
  new Promise((resolve, reject) => {
    if (!sessionId) return resolve(null);
    store.get(sessionId, (err, data) => {
      if (err) return reject(storeUnavailable("read", err));
      resolve((data as StoredOtpSession | null | undefined) ?? null);
    });
  });

export const setSession = (sessionId: string, data: session.SessionData): Promise<void> =>
  new Promise((resolve, reject) => {
    store.set(sessionId, data, (err) => {
      if (err) return reject(storeUnavailable("write", err));
      resolve();
    });
  });

export const saveSession = (req: {
  session: { save: (cb: (err?: unknown) => void) => void };
}): Promise<void> =>
  new Promise((resolve, reject) => {
    req.session.save((err?: unknown) => {
      if (err) return reject(storeUnavailable("save", err));
      resolve();
    });
  });

export const removeSession = (sessionId: string): Promise<void> =>
  new Promise((resolve) => {
    if (!sessionId) return resolve();
    store.destroy(sessionId, (err) => {
      if (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.warn("session", `Could not destroy ${sessionId}: ${message}`);
      }
      resolve();
    });
  });

export default sessionMiddleware;
