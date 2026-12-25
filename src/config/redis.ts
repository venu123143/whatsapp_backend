import { createClient } from "redis";
import { logger } from "../utils/logger.js";
import { withTimeout } from "../utils/withTimeout.js";

const INITIAL_RECONNECT_DELAY_MS = 100;
const MAX_RECONNECT_DELAY_MS = 10_000;
const CONNECT_TIMEOUT_MS = 10_000;
const QUIT_TIMEOUT_MS = 2_000;

export interface RedisClientOptions {
  failFastWhenOffline?: boolean;
}

const buildRedisClient = (url?: string, options: RedisClientOptions = {}) =>
  createClient({
    url,
    disableOfflineQueue: options.failFastWhenOffline === true,
    socket: {
      keepAlive: true,
      connectTimeout: CONNECT_TIMEOUT_MS,
      reconnectStrategy: (retries: number) => {
        const backoff = Math.min(INITIAL_RECONNECT_DELAY_MS * 2 ** retries, MAX_RECONNECT_DELAY_MS);
        return backoff + Math.floor(Math.random() * 100);
      },
    },
  });

export type RedisClient = ReturnType<typeof buildRedisClient>;

const registry = new Map<string, RedisClient>();
let shuttingDown = false;

export const isRedisShuttingDown = (): boolean => shuttingDown;
export const markRedisShuttingDown = (): void => {
  shuttingDown = true;
};

export const createRedisClient = (name: string, url?: string, options: RedisClientOptions = {}): RedisClient => {
  const existing = registry.get(name);
  if (existing) return existing;

  const client = buildRedisClient(url, options);

  client.on("error", (error: Error) => {
    logger.error(`redis:${name}`, error.message);
  });
  client.on("ready", () => logger.info(`redis:${name}`, "ready"));
  client.on("reconnecting", () => logger.warn(`redis:${name}`, "reconnecting..."));
  client.on("end", () => logger.warn(`redis:${name}`, "connection closed"));

  registry.set(name, client);
  return client;
};

export const connectRedisClient = async (name: string, client: RedisClient): Promise<boolean> => {
  try {
    if (!client.isOpen) {
      await withTimeout(client.connect(), CONNECT_TIMEOUT_MS);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`redis:${name}`, `initial connection failed: ${message}`);
  }

  if (!client.isReady) {
    logger.warn(`redis:${name}`, "not ready yet, continuing without it");
  }
  return client.isReady;
};

export const onRedisReady = (client: RedisClient, listener: () => void): void => {
  client.once("ready", listener);
};

export const logMemoryUsage = async (name: string, client: RedisClient): Promise<void> => {
  try {
    if (!client.isReady) return;
    const info = await client.info("memory");
    const usedMemory = info
      .split("\r\n")
      .find((line) => line.startsWith("used_memory:"))
      ?.split(":")[1];
    logger.info(`redis:${name}`, `memory usage: ${usedMemory || "unknown"} bytes`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.warn(`redis:${name}`, `could not read memory usage: ${message}`);
  }
};

export const isRedisHealthy = (name: string): boolean => Boolean(registry.get(name)?.isReady);

export const closeRedisClients = async (): Promise<void> => {
  shuttingDown = true;
  await Promise.all(
    Array.from(registry.entries()).map(async ([name, client]) => {
      try {
        if (client.isOpen) {
          await withTimeout(client.quit(), QUIT_TIMEOUT_MS);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn(`redis:${name}`, `failed to close cleanly: ${message}`);
        if (client.isOpen) {
          try {
            client.destroy();
          } catch {
            // already closed
          }
        }
      }
    })
  );
  registry.clear();
};
