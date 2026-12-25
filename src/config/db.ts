import mongoose from "mongoose";
import { LIMITS } from "../constants/index.js";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

mongoose.connection.on("error", (error: Error) => {
  logger.error("mongo", error.message);
});
mongoose.connection.on("disconnected", () => logger.warn("mongo", "disconnected"));
mongoose.connection.on("reconnected", () => logger.info("mongo", "reconnected"));

export const connectDatabase = async (): Promise<boolean> => {
  if (!env.databaseUrl) {
    logger.error("mongo", "DATABASE is not configured, skipping connection");
    return false;
  }

  try {
    await mongoose.connect(env.databaseUrl, {
      serverSelectionTimeoutMS: LIMITS.DB_SERVER_SELECTION_TIMEOUT_MS,
      maxPoolSize: LIMITS.DB_MAX_POOL_SIZE,
    });
    logger.info("mongo", "connection successful");
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(
      "mongo",
      `connection failed: ${message}, retrying in ${LIMITS.DB_RETRY_DELAY_MS / 1000}s`
    );
    setTimeout(() => {
      void connectDatabase();
    }, LIMITS.DB_RETRY_DELAY_MS).unref();
    return false;
  }
};

export const disconnectDatabase = async (): Promise<void> => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.disconnect();
  } else if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.destroy();
  }
};

export const isDatabaseHealthy = (): boolean => mongoose.connection.readyState === 1;

export default connectDatabase;
