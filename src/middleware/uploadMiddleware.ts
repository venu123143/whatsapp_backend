import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { NextFunction, Request, Response } from "express";
import multer, { type FileFilterCallback } from "multer";
import { ALLOWED_IMAGE_MIMES, HTTP_STATUS, LIMITS } from "../constants/index.js";
import FancyError from "../utils/FancyError.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOAD_DIR = path.resolve(__dirname, "../public/images");

const ensureUploadDir = (): void => {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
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
    const ext = path.extname(file.originalname) || ".jpg";
    const safeBase = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 60);
    const uniqueSuffix = `${Date.now()}_${Math.round(Math.random() * 1e9)}`;
    cb(null, `${safeBase}_${uniqueSuffix}${ext}`);
  },
});

const imageFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
): void => {
  if (ALLOWED_IMAGE_MIMES.has(file.mimetype) || file.mimetype.startsWith("image/")) {
    cb(null, true);
    return;
  }
  cb(new FancyError("Unsupported image format.", HTTP_STATUS.BAD_REQUEST, "UPLOAD_ERROR"));
};

export const uploadPhoto = multer({
  storage: diskStorage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: LIMITS.MAX_PROFILE_UPLOAD_BYTES,
    files: 1,
  },
});

export const chatUpload = multer({
  storage: diskStorage,
  limits: {
    fileSize: LIMITS.MAX_CHAT_UPLOAD_BYTES,
    files: LIMITS.MAX_CHAT_UPLOAD_COUNT,
  },
});

export const multerErrorHandler = (
  err: unknown,
  _req: Request,
  _res: Response,
  next: NextFunction
): void => {
  next(err);
};
