import type { Request, Response } from "express";
import { HTTP_STATUS } from "../constants/index.js";
import { callService } from "../services/call.service.js";
import type { CallStatus, CreateCallDto, UpdateCallDto } from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { parsePagination } from "../utils/MongoUtility.js";

const requireUserId = (req: Request): string => {
  if (!req.user) {
    throw new FancyError("User not found, login again.", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
  }
  return req.user._id.toString();
};

export const createCall = async (req: Request, res: Response): Promise<void> => {
  const userId = requireUserId(req);
  const call = await callService.createRoomCall(userId, req.body as CreateCallDto);
  res.status(HTTP_STATUS.CREATED).json({
    success: true,
    message: "Your call has started.",
    data: call,
  });
};

export const getCalls = async (req: Request, res: Response): Promise<void> => {
  const userId = requireUserId(req);
  const pagination = parsePagination(req.query.page, req.query.limit, 10);
  const result = await callService.getCallsHistory(userId, pagination);

  res.status(HTTP_STATUS.OK).json({
    success: true,
    message: "Your recent calls history fetched.",
    data: result.items,
    pagination: {
      page: result.page,
      limit: result.limit,
      total: result.total,
      hasMore: result.hasMore,
    },
  });
};

export const getLiveCalls = async (req: Request, res: Response): Promise<void> => {
  requireUserId(req);
  const pagination = parsePagination(req.query.page, req.query.limit, 10);
  const rawStatus = req.query.status as CallStatus | undefined;
  const result = await callService.getLiveCalls(rawStatus, pagination);

  res.status(HTTP_STATUS.OK).json({
    success: true,
    message: "Live calls fetched successfully.",
    data: result.items,
    pagination: {
      page: result.page,
      limit: result.limit,
      total: result.total,
      hasMore: result.hasMore,
    },
  });
};

export const updateCall = async (req: Request, res: Response): Promise<void> => {
  requireUserId(req);
  const updated = await callService.updateCallRecord(
    String(req.params.id),
    req.body as UpdateCallDto
  );

  res.status(HTTP_STATUS.OK).json({
    success: true,
    message: "Call updated successfully.",
    data: updated,
  });
};
