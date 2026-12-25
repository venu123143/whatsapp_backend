import type { NextFunction, Request, Response } from "express";
import type { ObjectSchema } from "joi";
import { HTTP_STATUS } from "../constants/index.js";
import FancyError from "../utils/FancyError.js";

export const validateBody =
  (schema: ObjectSchema) =>
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const value = await schema.validateAsync(req.body, {
        abortEarly: false,
        stripUnknown: true,
      });
      req.body = value;
      next();
    } catch (error) {
      const joiErr = error as { details?: Array<{ message: string }>; message?: string };
      const message =
        joiErr.details?.map((d) => d.message.replace(/["\\]/g, "")).join(", ") ||
        joiErr.message ||
        "Invalid request body";
      next(new FancyError(message, HTTP_STATUS.BAD_REQUEST, "VALIDATION_ERROR"));
    }
  };
