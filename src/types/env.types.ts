export interface AppEnvConfig {
  nodeEnv: "development" | "production" | "test";
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  secretKey: string;
  sessionSecret: string;
  redisUrl?: string;
  redisAdapterUrl?: string;
  socketAdminUi: boolean;
  allowedOrigins: string[];
  otpProviderUrl: string;
  otpTimeoutMs: number;
  cloudinary: {
    cloudName: string;
    apiKey: string;
    apiSecret: string;
  };
  s3: {
    endpoint: string;
    region: string;
    accessKey: string;
    tokenId: string;
    secretKey: string;
    accountId: string;
    bucketName: string;
    publicUrl: string;
    defaultTtl: number;
  };
  smtp: {
    host: string;
    port: number;
    user: string;
    password: string;
  };
}
