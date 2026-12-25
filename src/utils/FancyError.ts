import type { ErrorCode } from "../types/index.js";

export class FancyError extends Error {
  public readonly statusCode: number;
  public readonly code?: ErrorCode | string;

  constructor(message: string, statusCode: number, code?: ErrorCode | string) {
    super(message);
    this.name = "FancyError";
    this.statusCode = statusCode;
    this.code = code;
    Error.captureStackTrace?.(this, FancyError);
  }
}

export default FancyError;
