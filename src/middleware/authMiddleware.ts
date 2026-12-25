import { tokenService } from "../services/token.service.js";
import { tokenStoreService } from "../services/tokenStore.service.js";
import { hydrateCachedUser, userCacheService } from "../services/userCache.service.js";
import FancyError from "../utils/FancyError.js";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { HTTP_STATUS } from "../constants/index.js";
import type { AccessTokenPayload } from "../types/index.js";

export const authMiddleware = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  const token = tokenService.readAccessToken(req);
  if (!token) {
    throw new FancyError("No access token provided, please login again", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_MISSING");
  }

  let decoded: AccessTokenPayload;
  try {
    decoded = jwt.verify(token, env.secretKey) as AccessTokenPayload;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new FancyError("Access token expired", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_EXPIRED");
    }
    throw new FancyError("Not authorized, invalid token. Please login again", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_INVALID");
  }

  if (decoded.type !== "access" || !decoded._id) {
    throw new FancyError("Invalid access token type", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_INVALID");
  }

  // Single Redis MGET fetches both access token validity and cached user profile.
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const { accessToken: stored, cachedUserRaw } = await tokenStoreService.getAccessTokenAndCachedUser(tokenHash, decoded._id);
  if (!stored || stored.userId !== decoded._id || stored.jti !== decoded.jti) {
    throw new FancyError("Access token expired or revoked, please login again", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_EXPIRED");
  }

  const user = hydrateCachedUser(cachedUserRaw) ?? (await userCacheService.loadAndCache(decoded._id));
  if (!user) {
    throw new FancyError("User no longer exists, please login again", HTTP_STATUS.UNAUTHORIZED, "USER_NOT_FOUND");
  }

  req.user = user;
  req.tokenExpiresAt = tokenService.getAccessTokenMeta(decoded.exp).accessTokenExpiresAt;
  next();
};
