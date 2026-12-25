import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { env } from "../config/env.js";
import type { UploadedAsset } from "../types/index.js";

cloudinary.config({
  cloud_name: env.cloudinary.cloudName,
  api_key: env.cloudinary.apiKey,
  api_secret: env.cloudinary.apiSecret,
});

export const uploadImage = async (filePath: string): Promise<UploadedAsset> => {
  const upload: UploadApiResponse = await cloudinary.uploader.upload(filePath, {
    folder: "whatsapp",
    resource_type: "image",
  });
  return {
    url: upload.secure_url,
    asset_id: upload.asset_id,
    public_id: upload.public_id,
  };
};

export const deleteImage = async (publicId: string): Promise<{ result: string }> => {
  const deleted = (await cloudinary.uploader.destroy(publicId)) as { result?: string };
  return { result: deleted.result ?? "unknown" };
};
