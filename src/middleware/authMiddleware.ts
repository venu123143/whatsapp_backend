import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { HTTP_STATUS } from "../constants/index.js";
import { userRepository } from "../repositories/user.repository.js";
import { tokenService } from "../services/token.service.js";
import FancyError from "../utils/FancyError.js";

export const authMiddleware = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const token = tokenService.readAccessToken(req);
  if (!token) {
    throw new FancyError(
      "No access token provided, please login again",
      HTTP_STATUS.UNAUTHORIZED,
      "ACCESS_TOKEN_MISSING"
    );
  }

  let decoded;
  try {
    decoded = tokenService.verifyAccessToken(token);
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new FancyError(
        "Access token expired",
        HTTP_STATUS.UNAUTHORIZED,
        "ACCESS_TOKEN_EXPIRED"
      );
    }
    throw new FancyError(
      "Not authorized, invalid token. Please login again",
      HTTP_STATUS.UNAUTHORIZED,
      "ACCESS_TOKEN_INVALID"
    );
  }

  const user = await userRepository.findById(decoded._id);
  if (!user) {
    throw new FancyError(
      "User no longer exists, please login again",
      HTTP_STATUS.UNAUTHORIZED,
      "USER_NOT_FOUND"
    );
  }

  req.user = user;
  req.tokenExpiresAt = tokenService.getAccessTokenMeta(decoded.exp).accessTokenExpiresAt;
  next();
};
