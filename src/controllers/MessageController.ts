import type { Request, Response } from "express";
import { HTTP_STATUS } from "../constants/index.js";
import MessageModel from "../models/MessageModel.js";
import { chatService } from "../services/chat.service.js";
import FancyError from "../utils/FancyError.js";
import { assertValidObjectId } from "../utils/MongoUtility.js";

const parseLimit = (raw: unknown, fallback: number, max: number): number => {
  const num = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(num, max);
};

export const getChatsList = async (req: Request, res: Response): Promise<void> => {
  if (!req.user) {
    throw new FancyError("Not authorized", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_MISSING");
  }
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = parseLimit(req.query.limit, 20, 50);

  const page = await chatService.getUserConnectionsSummaryPage(req.user._id, {
    cursor,
    limit,
  });

  res.status(HTTP_STATUS.OK).json({
    success: true,
    data: page.connections,
    pagination: {
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      limit,
    },
  });
};

export const getChatMessages = async (req: Request, res: Response): Promise<void> => {
  if (!req.user) {
    throw new FancyError("Not authorized", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_MISSING");
  }
  const roomId = String(req.params.roomId ?? "");
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const before = typeof req.query.before === "string" ? req.query.before : undefined;
  const limit = parseLimit(req.query.limit, 30, 100);

  const page = await chatService.getRoomMessagesPage({ room_id: roomId, cursor, before, limit }, req.user._id.toString());

  res.status(HTTP_STATUS.OK).json({
    success: true,
    room_id: roomId,
    data: page.messages,
    pagination: {
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      limit,
    },
  });
};

export const createMessage = async (req: Request, res: Response): Promise<void> => {
  const msg = await MessageModel.create(req.body);
  res.status(HTTP_STATUS.CREATED).json(msg);
};

export const updateMessage = async (req: Request, res: Response): Promise<void> => {
  const id = assertValidObjectId(req.body?.id, "message ID");
  const patch: { message?: string; seen?: boolean } = {};
  if (req.body?.message !== undefined) patch.message = String(req.body.message);
  if (req.body?.seen !== undefined) patch.seen = Boolean(req.body.seen);

  const msg = await MessageModel.findByIdAndUpdate(id, { $set: patch }, { returnDocument: "after" }).exec();
  if (!msg) {
    throw new FancyError("Message not found", HTTP_STATUS.NOT_FOUND, "NOT_FOUND");
  }
  res.status(HTTP_STATUS.OK).json(msg);
};
