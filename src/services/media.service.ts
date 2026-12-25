import type { UploadedS3File } from "../types/index.js";
import { uploadImage } from "../utils/Cloudinary.js";
import { safeUnlink, safeUnlinkMany } from "../utils/fileCleanup.js";
import { deleteFileFromS3, getFileUrlFromS3, uploadFileToS3 } from "../utils/S3Storage.js";

export const mediaService = {
  uploadSingleImageToCloudinary: async (
    files?: Express.Multer.File[]
  ): Promise<string | undefined> => {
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
          const filename = await uploadFileToS3(file);
          return {
            filename,
            url: getFileUrlFromS3(filename),
          };
        })
      );
    } finally {
      await safeUnlinkMany(files.map((file) => file.path));
    }
  },

  deleteFromS3: async (key: string): Promise<boolean> => deleteFileFromS3(key),

  cleanupUploadedFiles: async (files?: Express.Multer.File[]): Promise<void> => {
    if (!files || files.length === 0) return;
    await Promise.all(files.map((file) => safeUnlink(file.path)));
  },
};
