import type { AuthenticatedSocket } from "../types/index.js";
import { logger } from "../utils/logger.js";

type AnySocketHandler = (...args: unknown[]) => unknown | Promise<unknown>;
type AnySocketMiddleware = (
  socket: AuthenticatedSocket,
  next: (err?: Error) => void
) => unknown | Promise<unknown>;

export const safeHandler = (
  event: string,
  handler: AnySocketHandler
): AnySocketHandler => {
  return async (...args: unknown[]) => {
    try {
      await handler(...args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`socket:${event}`, message, error);
      const lastArg = args[args.length - 1];
      if (typeof lastArg === "function") {
        (lastArg as (res: Record<string, unknown>) => void)({
          success: false,
          error: "Something went wrong, please try again",
          message: "Something went wrong, please try again",
        });
      }
    }
  };
};

export const safeMiddleware = (
  name: string,
  middleware: AnySocketMiddleware
): AnySocketMiddleware => {
  return async (socket, next) => {
    try {
      await middleware(socket, next);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`socket:${name}`, message, error);
      next(new Error("Connection failed, please try again"));
    }
  };
};

export const on = (
  socket: AuthenticatedSocket,
  event: string,
  handler: AnySocketHandler
): void => {
  socket.on(event, safeHandler(event, handler));
};
