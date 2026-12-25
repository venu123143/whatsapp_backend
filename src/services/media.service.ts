import fs from "fs";
import type { UploadedS3File } from "../types/index.js";
import { uploadImage } from "../utils/Cloudinary.js";
import { safeUnlink, safeUnlinkMany } from "../utils/fileCleanup.js";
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
          const stream = fs.createReadStream(file.path);
          try {
            const url = await s3Service.uploadStream(file.filename, stream, file.originalname, file.mimetype, file.size, FolderNameEnum.FILES);
            return {
              filename: `${FolderNameEnum.FILES}/${file.filename}`,
              url,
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

  cleanupUploadedFiles: async (files?: Express.Multer.File[]): Promise<void> => {
    if (!files || files.length === 0) return;
    await Promise.all(files.map((file) => safeUnlink(file.path)));
  },
};
