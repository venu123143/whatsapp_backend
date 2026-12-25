import dotenv from "dotenv";
import { DEFAULT_ALLOWED_ORIGINS, S3_CONSTANTS } from "../constants/index.js";
import type { AppEnvConfig } from "../types/index.js";

dotenv.config();

const parsePort = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseOrigins = (raw?: string): string[] => {
  if (!raw?.trim()) return [...DEFAULT_ALLOWED_ORIGINS];
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
};

const nodeEnv =
  process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test"
    ? process.env.NODE_ENV
    : "development";

export const env: AppEnvConfig = {
  nodeEnv,
  isProduction: nodeEnv === "production",
  port: parsePort(process.env.PORT, 5000),
  databaseUrl: process.env.DATABASE ?? "",
  secretKey: process.env.SECRET_KEY ?? "",
  sessionSecret: process.env.SESSION_SECRET ?? process.env.SECRET_KEY ?? "whatsapp-session-dev-secret",
  redisUrl: process.env.REDIS_URL,
  redisAdapterUrl: process.env.REDIS_ADAPTOR ?? process.env.REDIS_URL,
  socketAdminUi: process.env.SOCKET_ADMIN_UI === "true",
  allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGINS),
  otpProviderUrl: process.env.OTP_PROVIDER_URL ?? "https://api.oncemore.io/auth",
  otpTimeoutMs: parsePort(process.env.OTP_TIMEOUT_MS, 10_000),
  cloudinary: {
    cloudName: process.env.CLOUD_NAME ?? "",
    apiKey: process.env.API_KEY ?? "",
    apiSecret: process.env.API_SECRET ?? "",
  },
  s3: {
    endpoint: process.env.S3_ENDPOINT ?? "",
    region: process.env.S3_REGION ?? "auto",
    accessKey: process.env.S3_ACCESS_KEY ?? process.env.S3_TOKEN_ID ?? "",
    tokenId: process.env.S3_TOKEN_ID ?? "",
    secretKey: process.env.S3_SECRET_KEY ?? "",
    accountId: process.env.S3_ACCOUNT_ID ?? "",
    bucketName: process.env.S3_BUCKET_NAME ?? "",
    publicUrl: process.env.S3_PUBLIC_URL ?? "https://pub-1dcaf054bca64dc586ed8817e6affbd4.r2.dev",
    defaultTtl: parsePort(process.env.S3_DEFAULT_TTL, S3_CONSTANTS.DEFAULT_TTL_SECONDS),
  },
  smtp: {
    host: process.env.SMTP_HOST ?? "smtp.gmail.com",
    port: parsePort(process.env.SMTP_PORT, 587),
    user: process.env.SMTP_MAIL ?? process.env.SMPT_MAIL ?? "",
    password: process.env.SMTP_PASSWORD ?? process.env.SMPT_PASSWORD ?? "",
  },
};
