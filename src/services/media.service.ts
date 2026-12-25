import fs from "fs";
import type { UploadedS3File } from "../types/index.js";
import { uploadImage } from "../utils/Cloudinary.js";
import { safeUnlink, safeUnlinkMany } from "../utils/fileCleanup.js";
import { resolveFileType } from "../utils/fileTypes.js";
import { logger } from "../utils/logger.js";
import s3Service, { FolderNameEnum } from "./s3.service.js";

export const mediaService = {
  uploadSingleImageToCloudinary: async (files?: Express.Multer.File[]): Promise<string | undefined> => {
    if (!files || files.length === 0) return undefined;

    const target = files[0];
    try {
      const uploaded = await uploadImage(target.path);
      return uploaded.url;
    } finally {
      await safeUnlinkMany(files.map((file) => file.path));
    }
  },

  uploadFilesToS3: async (files: Express.Multer.File[]): Promise<UploadedS3File[]> => {
    try {
      return await Promise.all(
        files.map(async (file) => {
          const resolved = resolveFileType({ mimetype: file.mimetype, filename: file.originalname });
          const folder = (resolved?.folder ?? FolderNameEnum.FILES) as FolderNameEnum;
          const mimeType = resolved?.mime ?? file.mimetype;
          const stream = fs.createReadStream(file.path);
          try {
            const url = await s3Service.uploadStream(file.filename, stream, file.originalname, mimeType, file.size, folder);
            return {
              filename: `${folder}/${file.filename}`,
              url,
              mimetype: mimeType,
              size: file.size,
              originalName: file.originalname,
              category: resolved?.category,
            };
          } finally {
            stream.destroy();
          }
        })
      );
    } finally {
      await safeUnlinkMany(files.map((file) => file.path));
    }
  },

  deleteFromS3: async (key: string): Promise<boolean> => {
    await s3Service.deleteFile(key);
    return true;
  },

  /**
   * Deletes an uploaded object from our S3/R2 bucket by its CDN/object URL.
   * Safely ignores external URLs (not belonging to our bucket) and logs transient errors
   * without throwing so message deletion always succeeds.
   */
  deleteByUrl: async (url?: string | null): Promise<boolean> => {
    if (!url?.trim()) return false;
    const key = s3Service.keyFromCDNUrl(url);
    if (!key) return false;
    try {
      await s3Service.deleteFile(key);
      logger.info("media", `Deleted S3 object: ${key}`);
      return true;
    } catch (error) {
      logger.error("media", `Failed to delete S3 object: ${key}`, error);
      return false;
    }
  },

  cleanupUploadedFiles: async (files?: Express.Multer.File[]): Promise<void> => {
    if (!files || files.length === 0) return;
    await Promise.all(files.map((file) => safeUnlink(file.path)));
  },
};
