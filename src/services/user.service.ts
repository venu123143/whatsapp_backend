import { HTTP_STATUS } from "../constants/index.js";
import { userRepository } from "../repositories/user.repository.js";
import type { IUserDocument, UpdateUserDto, UploadedS3File } from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { assertValidObjectId } from "../utils/MongoUtility.js";
import { mediaService } from "./media.service.js";
import { userCacheService } from "./userCache.service.js";

export const userService = {
  getAllExcept: (currentUserId: string): Promise<IUserDocument[]> =>
    userRepository.findAllExcept(currentUserId),

  updateProfile: async (targetUserId: string, actorUserId: string, patch: UpdateUserDto): Promise<IUserDocument> => {
    const validTargetId = assertValidObjectId(targetUserId, "user ID");
    if (actorUserId !== validTargetId) {
      throw new FancyError("You can only update your own profile", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }

    const updated = await userRepository.updateById(validTargetId, patch);
    if (!updated) {
      throw new FancyError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
    }
    await userCacheService.invalidate(validTargetId);
    return updated;
  },

  updateAvatar: async (targetUserId: string, actorUserId: string, files?: Express.Multer.File[]): Promise<IUserDocument> => {
    const validTargetId = assertValidObjectId(targetUserId, "user ID");
    if (actorUserId !== validTargetId) {
      await mediaService.cleanupUploadedFiles(files);
      throw new FancyError("You can only update your own profile", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
    }

    const uploadedUrl = await mediaService.uploadSingleImageToCloudinary(files);
    if (!uploadedUrl) {
      throw new FancyError("No profile image file provided", HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
    }

    const updated = await userRepository.updateById(validTargetId, { profile: uploadedUrl });
    if (!updated) {
      throw new FancyError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
    }
    await userCacheService.invalidate(validTargetId);
    return updated;
  },

  uploadChatImages: async (files?: Express.Multer.File[]): Promise<UploadedS3File[]> => {
    if (!files || files.length === 0) {
      throw new FancyError("No files were uploaded", HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
    }
    return mediaService.uploadFilesToS3(files);
  },

  deleteChatImage: (key: string): Promise<boolean> => {
    if (!key?.trim()) {
      throw new FancyError("File key is required", HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR");
    }
    return mediaService.deleteFromS3(key.trim());
  },
};
