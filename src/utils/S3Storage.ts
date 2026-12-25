import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import fs from "fs";
import { env } from "../config/env.js";
import { HTTP_STATUS } from "../constants/index.js";
import FancyError from "./FancyError.js";
import { logger } from "./logger.js";

let clientInstance: S3Client | null = null;

const getS3Client = (): S3Client => {
  if (!clientInstance) {
    clientInstance = new S3Client({
      region: "auto",
      endpoint: env.s3.endpoint,
      credentials: {
        accessKeyId: env.s3.tokenId,
        secretAccessKey: env.s3.secretKey,
      },
    });
  }
  return clientInstance;
};

export const uploadFileToS3 = async (file: Express.Multer.File): Promise<string> => {
  const readStream = fs.createReadStream(file.path);
  try {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: env.s3.bucketName,
        Key: file.filename,
        Body: readStream,
        ContentType: file.mimetype,
      })
    );
    return file.filename;
  } finally {
    readStream.destroy();
  }
};

export const getFileUrlFromS3 = (key: string): string => {
  const baseUrl = env.s3.publicUrl.replace(/\/+$/, "");
  return `${baseUrl}/${encodeURIComponent(key)}`;
};

export const deleteFileFromS3 = async (key: string): Promise<boolean> => {
  try {
    await getS3Client().send(
      new DeleteObjectCommand({
        Bucket: env.s3.bucketName,
        Key: key,
      })
    );
    return true;
  } catch (error) {
    logger.error("s3", `Unable to delete file ${key}`, error);
    throw new FancyError("Unable to delete file from storage", HTTP_STATUS.BAD_REQUEST);
  }
};

export const deleteMultipleFilesFromS3 = async (keys: string[]): Promise<string[]> => {
  if (keys.length === 0) return [];
  try {
    const response = await getS3Client().send(
      new DeleteObjectsCommand({
        Bucket: env.s3.bucketName,
        Delete: {
          Objects: keys.map((key) => ({ Key: key })),
        },
      })
    );
    return (response.Deleted ?? []).map((item) => item.Key ?? "").filter(Boolean);
  } catch (error) {
    logger.error("s3", `Unable to delete multiple files`, error);
    throw new FancyError("Unable to delete files from storage", HTTP_STATUS.BAD_REQUEST);
  }
};
