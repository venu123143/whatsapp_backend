import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { NextFunction, Request, Response } from "express";
import multer, { type FileFilterCallback } from "multer";
import { ALLOWED_CHAT_FILE_CATEGORIES, HTTP_STATUS, LIMITS, type FileCategory } from "../constants/index.js";
import FancyError from "../utils/FancyError.js";
import { getFileExtension, resolveFileType } from "../utils/fileTypes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOAD_DIR = path.resolve(__dirname, "../public/images");

const ensureUploadDir = (): void => {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
};

const createUploadFilter = (allowedCategories: readonly FileCategory[], errorMessage: string) =>
  (_req: Request, file: Express.Multer.File, cb: FileFilterCallback): void => {
    const resolved = resolveFileType({ mimetype: file.mimetype, filename: file.originalname });
    if (resolved && allowedCategories.includes(resolved.category)) {
      file.mimetype = resolved.mime;
      cb(null, true);
      return;
    }
    cb(new FancyError(errorMessage, HTTP_STATUS.BAD_REQUEST, "UPLOAD_ERROR"));
  };

const diskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      ensureUploadDir();
      cb(null, UPLOAD_DIR);
    } catch (error) {
      cb(error as Error, UPLOAD_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const rawExt = getFileExtension(file.originalname);
    const resolved = resolveFileType({ mimetype: file.mimetype, filename: file.originalname });
    const ext = rawExt || resolved?.defaultExtension || ".bin";
    const safeBase = path
      .basename(file.originalname || "file", rawExt)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 60);
    const uniqueSuffix = `${Date.now()}_${Math.round(Math.random() * 1e9)}`;
    cb(null, `${safeBase || "file"}_${uniqueSuffix}${ext}`);
  },
});

export const uploadPhoto = multer({
  storage: diskStorage,
  fileFilter: createUploadFilter(["image"], "Unsupported image format."),
  limits: {
    fileSize: LIMITS.MAX_PROFILE_UPLOAD_BYTES,
    files: 1,
  },
});

export const chatUpload = multer({
  storage: diskStorage,
  fileFilter: createUploadFilter(ALLOWED_CHAT_FILE_CATEGORIES, "Unsupported file type."),
  limits: {
    fileSize: LIMITS.MAX_CHAT_UPLOAD_BYTES,
    files: LIMITS.MAX_CHAT_UPLOAD_COUNT,
  },
});

export const multerErrorHandler = (err: unknown, _req: Request, _res: Response, next: NextFunction): void => {
  next(err);
};
