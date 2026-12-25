import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { HTTP_STATUS } from "../constants/index.js";
import FancyError from "../utils/FancyError.js";
import { logger } from "../utils/logger.js";

const STATUS_TITLES: Record<number, string> = {
  [HTTP_STATUS.BAD_REQUEST]: "Validation Error",
  [HTTP_STATUS.UNAUTHORIZED]: "Unauthorized",
  [HTTP_STATUS.FORBIDDEN]: "Forbidden",
  [HTTP_STATUS.NOT_FOUND]: "Not Found",
  [HTTP_STATUS.CONFLICT]: "Conflict",
  [HTTP_STATUS.TOO_MANY_REQUESTS]: "Too Many Requests",
  [HTTP_STATUS.INTERNAL_ERROR]: "Internal Server Error",
  [HTTP_STATUS.SERVICE_UNAVAILABLE]: "Service Unavailable",
};

interface ExtendedError extends Error {
  statusCode?: number;
  code?: string | number;
  isJoi?: boolean;
  keyValue?: Record<string, unknown>;
}

const normalizeError = (
  err: ExtendedError
): { statusCode: number; message: string; code?: string } => {
  if (err instanceof FancyError) {
    return {
      statusCode: err.statusCode,
      message: err.message,
      code: err.code ? String(err.code) : undefined,
    };
  }

  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: "File exceeds the allowed size limit.",
        code: "UPLOAD_ERROR",
      };
    }
    if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
      return {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: "Maximum allowed file count exceeded.",
        code: "UPLOAD_ERROR",
      };
    }
    return {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      message: err.message,
      code: "UPLOAD_ERROR",
    };
  }

  if (err.isJoi) {
    return {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      message: err.message.replace(/["\\]/g, ""),
      code: "VALIDATION_ERROR",
    };
  }

  if (err.name === "CastError") {
    return {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      message: "Invalid resource identifier format.",
      code: "VALIDATION_ERROR",
    };
  }

  if (err.code === 11000 && err.keyValue) {
    const duplicateField = Object.keys(err.keyValue)[0] ?? "field";
    return {
      statusCode: HTTP_STATUS.CONFLICT,
      message: `Duplicate value for ${duplicateField}.`,
      code: "CONFLICT",
    };
  }

  return {
    statusCode: err.statusCode || HTTP_STATUS.INTERNAL_ERROR,
    message: err.message || "Internal Server Error",
    code: typeof err.code === "string" ? err.code : undefined,
  };
};

export const ErrorHandler = (
  err: ExtendedError,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const { statusCode, message, code } = normalizeError(err);

  if (statusCode >= HTTP_STATUS.INTERNAL_ERROR) {
    logger.error("http", `${req.method} ${req.originalUrl} -> ${message}`, err);
  }

  res.status(statusCode).json({
    success: false,
    title: STATUS_TITLES[statusCode] || "Error",
    message,
    code,
    statusCode,
  });
};

export default ErrorHandler;
