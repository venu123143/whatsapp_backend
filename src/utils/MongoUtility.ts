import mongoose, { Types } from "mongoose";
import { HTTP_STATUS, LIMITS } from "../constants/index.js";
import type { PaginationQuery } from "../types/index.js";
import FancyError from "./FancyError.js";

export const isValidObjectId = (id: unknown): id is string =>
  typeof id === "string" && mongoose.Types.ObjectId.isValid(id);

export const assertValidObjectId = (id: unknown, label = "ID"): string => {
  if (id instanceof Types.ObjectId) return id.toString();
  if (!isValidObjectId(id)) {
    throw new FancyError(`Invalid ${label}`, HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
  }
  return id;
};

export const toObjectId = (id: string | Types.ObjectId): Types.ObjectId => {
  if (id instanceof Types.ObjectId) return id;
  return new mongoose.Types.ObjectId(assertValidObjectId(id));
};

export const tryToObjectId = (id: string | Types.ObjectId): Types.ObjectId | null => {
  if (id instanceof Types.ObjectId) return id;
  return isValidObjectId(id) ? new mongoose.Types.ObjectId(id) : null;
};

export const parsePagination = (
  rawPage: unknown,
  rawLimit: unknown,
  defaultLimit: number = LIMITS.DEFAULT_LIMIT
): PaginationQuery => {
  const parsedPage = Number.parseInt(String(rawPage ?? LIMITS.DEFAULT_PAGE), 10);
  const parsedLimit = Number.parseInt(String(rawLimit ?? defaultLimit), 10);

  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : LIMITS.DEFAULT_PAGE;
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, LIMITS.MAX_LIMIT)
      : defaultLimit;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
};
