import type { MeetspaceAckCallback } from "../types/index.js";
import {
  registerSafeHandler,
  sendErrorAck,
  sendSuccessAck,
  type MeetspaceHandlerContext,
} from "../socket/socketHelpers.js";

/**
 * Shared base class for all Meetspace socket handler classes.
 * Centralizes context access, safe event registration, and typed acknowledgements (DRY).
 */
export abstract class BaseMeetspaceHandler {
  constructor(protected readonly context: MeetspaceHandlerContext) { }

  public abstract register(): void;

  protected on(event_name: string, handler: (...args: unknown[]) => Promise<void> | void): void {
    registerSafeHandler(this.context.socket, this.context.logger, event_name, handler);
  }

  protected ackSuccess<T>(callback: MeetspaceAckCallback<T> | undefined, data: T): void {
    sendSuccessAck(callback, data);
  }

  protected ackError<T = never>(callback: MeetspaceAckCallback<T> | undefined, error: string, code?: string): void {
    sendErrorAck(callback, error, code);
  }
}
