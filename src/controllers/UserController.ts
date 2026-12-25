import type { Request, Response } from "express";
import { HTTP_STATUS } from "../constants/index.js";
import { userService } from "../services/user.service.js";
import type { UpdateUserDto } from "../types/index.js";
import FancyError from "../utils/FancyError.js";

export {
  sendOtp as SendOtpViaSms,
  verifyOtp,
  refreshAccessToken,
  getCurrentUser,
  logoutUser,
  logoutAllDevices,
} from "./AuthController.js";

const requireUserId = (req: Request): string => {
  if (!req.user) {
    throw new FancyError("Not authorized", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_MISSING");
  }
  return req.user._id.toString();
};

export const UpdateUser = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const updated = await userService.updateProfile(
    String(req.params.id),
    actorId,
    req.body as UpdateUserDto
  );
  res.status(HTTP_STATUS.OK).json(updated);
};

export const updateProfile = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const files = req.files as Express.Multer.File[] | undefined;
  const updated = await userService.updateAvatar(String(req.params.id), actorId, files);
  res.status(HTTP_STATUS.OK).json(updated);
};

export const getAllUsers = async (req: Request, res: Response): Promise<void> => {
  const actorId = requireUserId(req);
  const users = await userService.getAllExcept(actorId);
  res.status(HTTP_STATUS.OK).json(users);
};

export const uploadImagesToS3 = async (req: Request, res: Response): Promise<void> => {
  const files = req.files as Express.Multer.File[] | undefined;
  const uploadedFiles = await userService.uploadChatImages(files);
  res.status(HTTP_STATUS.OK).json({
    success: true,
    message: "Files uploaded successfully",
    data: uploadedFiles,
  });
};

export const deleteFromS3 = async (req: Request, res: Response): Promise<void> => {
  const deleted = await userService.deleteChatImage(String(req.params.key ?? ""));
  res.status(HTTP_STATUS.OK).json({
    success: true,
    message: "File deleted successfully",
    data: { deleted },
  });
};
