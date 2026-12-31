import http from "http";
import express, { type Application, type Request, type Response } from "express";
import cors, { type CorsOptions } from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import morgan from "morgan";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { instrument } from "@socket.io/admin-ui";

import { env } from "./config/env.js";
import { connectDatabase, disconnectDatabase, isDatabaseHealthy } from "./config/db.js";
import {
  closeRedisClients,
  connectRedisClient,
  createRedisClient,
  isRedisHealthy,
  markRedisShuttingDown,
  onRedisReady,
  type RedisClient,
} from "./config/redis.js";
import { socketMiddleware } from "./config/ConnectSession.js";
import {
  HTTP_STATUS,
  LIMITS,
  REDIS_NAMES,
  SESSION_HEADERS,
  SOCKET_NAMESPACES,
} from "./constants/index.js";
import ErrorHandler from "./middleware/Errors.js";
import CallsRouter from "./routes/CallsRoute.js";
import GroupRouter from "./routes/GroupRoute.js";
import MsgRouter from "./routes/MessageRoute.js";
import UserRouter from "./routes/UserRoute.js";
import { setGroupRoomChatNamespace } from "./services/groupRoom.service.js";
import { connectSessionStore } from "./services/session.service.js";
import { authorizeUser, joinUserToOwnRoom, registerChatHandlers } from "./sockets/chatNamespace.js";
import { registerCallHandlers } from "./sockets/callsNamespace.js";
import { safeMiddleware } from "./sockets/socketHandlers.js";
import type { CallsNamespace, CallsSocket, ChatNamespace, ChatSocket } from "./types/index.js";
import { createMeetspaceModule, type MeetspaceModule } from "./meetspace/index.js";
import { logger } from "./utils/logger.js";
import { registerProcessGuards } from "./utils/processGuards.js";
import { withTimeout } from "./utils/withTimeout.js";

class AppServer {
  public readonly app: Application;
  public readonly server: http.Server;
  public readonly io: Server;
  public readonly chatNamespace: ChatNamespace;
  public readonly callsNamespace: CallsNamespace;
  public readonly meetspace: MeetspaceModule;
  private pubClient?: RedisClient;
  private subClient?: RedisClient;
  private adapterAttached = false;

  constructor() {
    this.app = express();
    this.server = http.createServer(this.app);

    this.io = new Server(this.server, {
      cors: {
        origin: [...env.allowedOrigins, "https://admin.socket.io"],
        methods: ["GET", "POST", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", ...SESSION_HEADERS],
        exposedHeaders: [...SESSION_HEADERS],
        credentials: true,
      },
      transports: ["websocket", "polling"],
      pingTimeout: 60_000,
      pingInterval: 25_000,
      maxHttpBufferSize: 15 * 1024 * 1024,
    });

    this.chatNamespace = this.io.of(SOCKET_NAMESPACES.CHAT) as ChatNamespace;
    this.callsNamespace = this.io.of(SOCKET_NAMESPACES.CALLS) as CallsNamespace;
    setGroupRoomChatNamespace(this.chatNamespace);

    this.configureMiddlewares();
    this.configureRoutes();
    this.configureSockets();
    this.meetspace = createMeetspaceModule({
      io: this.io,
      auth_middleware: safeMiddleware("meetspaceAuth", socketMiddleware),
      logger,
      onCallUpdated: (notification) => {
        this.chatNamespace.to(notification.room_id).emit("call_log_updated", {
          roomId: notification.room_id,
          callId: notification.call_id,
          status: notification.status,
          callDuration: notification.duration_seconds,
          endedAt: notification.ended_at,
        });
      },
    });
    this.app.use(ErrorHandler);
  }

  private configureMiddlewares(): void {
    this.app.set("trust proxy", 1);
    this.app.use(
      helmet({
        crossOriginResourcePolicy: { policy: "cross-origin" },
      })
    );

    const corsOptions: CorsOptions = {
      origin: env.allowedOrigins,
      credentials: true,
      exposedHeaders: [...SESSION_HEADERS],
    };
    this.app.use(cors(corsOptions));
    this.app.options(/.*/, cors(corsOptions));

    this.app.use(express.json({ limit: "10mb" }));
    this.app.use(express.urlencoded({ extended: true, limit: "10mb" }));
    this.app.use(cookieParser());
    this.app.use(morgan(env.isProduction ? "combined" : "dev"));

    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 60,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        success: false,
        title: "Too Many Requests",
        message: "Too many auth requests, please try again later.",
        code: "RATE_LIMITED",
        statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
      },
    });
    this.app.use("/api/users/sendotp", authLimiter);
    this.app.use("/api/users/verifyotp", authLimiter);

    const refreshLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 120,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        success: false,
        title: "Too Many Requests",
        message: "Too many session refresh requests, please try again later.",
        code: "RATE_LIMITED",
        statusCode: HTTP_STATUS.TOO_MANY_REQUESTS,
      },
    });
    this.app.use("/api/users/refresh", refreshLimiter);
  }

  private configureRoutes(): void {
    this.app.get("/", (_req: Request, res: Response) => {
      res.status(HTTP_STATUS.OK).json({
        success: true,
        service: "whatsapp-backend",
        version: "2.0.0",
      });
    });

    this.app.get("/health", (_req: Request, res: Response) => {
      const dependencies = {
        mongo: isDatabaseHealthy(),
        sessionRedis: isRedisHealthy(REDIS_NAMES.SESSION),
        adapterRedis: isRedisHealthy(REDIS_NAMES.ADAPTER_PUB),
        meetspace: this.meetspace.isHealthy(),
      };
      const healthy = Object.values(dependencies).every(Boolean);
      res.status(healthy ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE).json({
        status: healthy ? "ok" : "degraded",
        uptime: Math.round(process.uptime()),
        dependencies,
      });
    });

    this.app.use("/api/users", UserRouter);
    this.app.use("/api/msg", MsgRouter);
    this.app.use("/api/groups", GroupRouter);
    this.app.use("/api/calls", CallsRouter);

    this.app.use((req: Request, res: Response) => {
      res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        title: "Not Found",
        message: `Route ${req.method} ${req.originalUrl} not found`,
        code: "NOT_FOUND",
        statusCode: HTTP_STATUS.NOT_FOUND,
      });
    });
  }

  private configureSockets(): void {
    this.chatNamespace.use(safeMiddleware("auth", socketMiddleware));
    this.chatNamespace.use(safeMiddleware("authorizeUser", authorizeUser));

    this.callsNamespace.use(safeMiddleware("auth", socketMiddleware));
    this.callsNamespace.use(safeMiddleware("joinOwnRoom", joinUserToOwnRoom));

    this.chatNamespace.on("connection", (socket) =>
      registerChatHandlers(this.chatNamespace, socket as ChatSocket)
    );
    this.callsNamespace.on("connection", (socket) =>
      registerCallHandlers(socket as CallsSocket, {
        callsNamespace: this.callsNamespace,
        chatNamespace: this.chatNamespace,
      })
    );

    if (env.socketAdminUi) {
      instrument(this.io, { auth: false });
    }
  }

  private async connectSocketAdapter(): Promise<void> {
    this.pubClient = createRedisClient(REDIS_NAMES.ADAPTER_PUB, env.redisAdapterUrl);
    this.subClient = createRedisClient(REDIS_NAMES.ADAPTER_SUB, env.redisAdapterUrl);

    const attachAdapter = (): void => {
      if (this.adapterAttached) return;
      if (!this.pubClient?.isReady || !this.subClient?.isReady) return;
      this.io.adapter(createAdapter(this.pubClient, this.subClient));
      this.adapterAttached = true;
      logger.info("socket", "redis adapter attached");
    };

    await Promise.all([
      connectRedisClient(REDIS_NAMES.ADAPTER_PUB, this.pubClient),
      connectRedisClient(REDIS_NAMES.ADAPTER_SUB, this.subClient),
    ]);

    attachAdapter();
    if (!this.adapterAttached) {
      logger.warn("socket", "running without redis adapter (single-instance rooms)");
      onRedisReady(this.pubClient, attachAdapter);
      onRedisReady(this.subClient, attachAdapter);
    }
  }

  public async start(): Promise<void> {
    this.listen();
    await Promise.all([
      connectDatabase(),
      connectSessionStore(),
      this.connectSocketAdapter(),
      this.meetspace.initialize(),
    ]);
  }

  private listen(): void {
    this.server.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") {
        logger.error("server", `port ${env.port} is already in use`);
        process.exit(1);
      }
      logger.error("server", error.message);
    });

    this.server.listen(env.port, () => {
      logger.info("server", `running on port ${env.port} (${env.nodeEnv})`);
    });
  }

  public async shutdown(reason: string): Promise<void> {
    logger.info("server", `shutting down (${reason})`);
    markRedisShuttingDown();
    const TIMED_OUT = Symbol("timed-out");

    const runStep = async (name: string, task: Promise<unknown>): Promise<void> => {
      const startedAt = Date.now();
      const result = await withTimeout<unknown>(task, LIMITS.SHUTDOWN_CLOSE_TIMEOUT_MS, TIMED_OUT);
      if (result === TIMED_OUT) {
        logger.warn("server", `${name} did not close within ${LIMITS.SHUTDOWN_CLOSE_TIMEOUT_MS}ms`);
        return;
      }
      logger.info("server", `${name} closed in ${Date.now() - startedAt}ms`);
    };

    const httpClosed = new Promise<void>((resolve) => this.io.close(() => resolve()));
    this.server.closeAllConnections?.();

    await runStep("http/socket.io", httpClosed);
    await runStep("meetspace", this.meetspace.shutdown());
    await runStep("redis", closeRedisClients());
    await runStep("mongo", disconnectDatabase());
    logger.info("server", "shutdown complete");
  }
}

const application = new AppServer();

registerProcessGuards({
  shutdown: (reason) => application.shutdown(reason),
  forceExitAfterMs: LIMITS.PROCESS_FORCE_EXIT_MS,
});

void application.start();

export default application;
