import crypto from "crypto";
import type { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { AUTH_CONSTANTS, HTTP_STATUS } from "../constants/index.js";
import { userRepository } from "../repositories/user.repository.js";
import type {
  AccessTokenMeta,
  AccessTokenPayload,
  IssuedTokens,
  IUserDocument,
  RotateRefreshResult,
  TokenIssueContext,
} from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { tokenStoreService } from "./tokenStore.service.js";

const getSecretKey = (): jwt.Secret => {
  if (!env.secretKey) {
    throw new FancyError("SECRET_KEY is not configured on the server", HTTP_STATUS.INTERNAL_ERROR, "INTERNAL_ERROR");
  }
  return env.secretKey;
};

const hashToken = (rawToken: string): string =>
  crypto.createHash("sha256").update(rawToken).digest("hex");

const buildCookieOptions = (maxAge: number): CookieOptions => ({
  httpOnly: true,
  secure: env.isProduction,
  sameSite: env.isProduction ? "none" : "lax",
  path: "/",
  maxAge,
});

export const getAccessTokenMeta = (expUnixSeconds?: number): AccessTokenMeta => {
  if (typeof expUnixSeconds === "number" && Number.isFinite(expUnixSeconds)) {
    const expiresAtMs = expUnixSeconds * 1000;
    return {
      accessTokenExpiresAt: new Date(expiresAtMs).toISOString(),
      accessTokenExpiresIn: Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000)),
    };
  }
  return {
    accessTokenExpiresAt: new Date(Date.now() + AUTH_CONSTANTS.ACCESS_TOKEN_TTL_MS).toISOString(),
    accessTokenExpiresIn: AUTH_CONSTANTS.ACCESS_TOKEN_TTL_SECONDS,
  };
};

export const signAndStoreAccessToken = async (user: IUserDocument, family: string): Promise<string> => {
  const userId = user._id.toString();
  const jti = crypto.randomUUID();
  const accessToken = jwt.sign({ _id: userId, type: "access", jti, family }, getSecretKey(), { expiresIn: AUTH_CONSTANTS.ACCESS_TOKEN_TTL });

  await tokenStoreService.saveAccessToken(hashToken(accessToken), {
    userId,
    family,
    jti,
    expiresAt: Date.now() + AUTH_CONSTANTS.ACCESS_TOKEN_TTL_MS,
  });

  return accessToken;
};

export const verifyAccessToken = async (token: string): Promise<AccessTokenPayload> => {
  const decoded = jwt.verify(token, getSecretKey()) as AccessTokenPayload;
  if (decoded.type !== "access" || !decoded._id) {
    throw new FancyError("Invalid access token type", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_INVALID");
  }

  const stored = await tokenStoreService.getAccessToken(hashToken(token));
  if (!stored || stored.userId !== decoded._id || stored.jti !== decoded.jti) {
    throw new FancyError("Access token expired or revoked, please login again", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_EXPIRED");
  }

  return decoded;
};

export const issueRefreshToken = async (userId: string, context: TokenIssueContext = {}): Promise<{ token: string; family: string; tokenHash: string }> => {
  const token = crypto.randomBytes(64).toString("hex");
  const tokenHash = hashToken(token);
  const family = context.family ?? crypto.randomUUID();

  await tokenStoreService.saveRefreshToken(tokenHash, {
    userId,
    family,
    expiresAt: Date.now() + AUTH_CONSTANTS.REFRESH_TOKEN_TTL_MS,
    usedAt: null,
    revokedAt: null,
    replacedByHash: null,
    userAgent: context.userAgent,
    ip: context.ip,
  });

  return { token, family, tokenHash };
};

export const issueTokenPair = async (user: IUserDocument, req: Request): Promise<IssuedTokens> => {
  const userId = user._id.toString();
  const family = crypto.randomUUID();

  const [accessToken, refresh] = await Promise.all([
    signAndStoreAccessToken(user, family),
    issueRefreshToken(userId, {
      family,
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    }),
  ]);

  return { accessToken, refreshToken: refresh.token };
};

export const rotateRefreshToken = async (rawToken: string | undefined, req: Request): Promise<RotateRefreshResult> => {
  if (!rawToken) {
    throw new FancyError("No refresh token provided, please login again", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_MISSING");
  }

  const presentedHash = hashToken(rawToken);
  const { status, record } = await tokenStoreService.claimRefreshTokenForRotation(presentedHash);

  if (status !== "CLAIMED" || !record) {
    switch (status) {
      case "EXPIRED":
        throw new FancyError("Refresh token expired, please login again", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_EXPIRED");
      case "REVOKED":
        throw new FancyError("Session has been revoked, please login again", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_REVOKED");
      case "CONCURRENT":
        throw new FancyError("Session is already being refreshed", HTTP_STATUS.CONFLICT, "REFRESH_TOKEN_CONCURRENT");
      case "REUSED":
        if (record) {
          await tokenStoreService.revokeFamily(record.family, record.userId);
        }
        throw new FancyError("Refresh token already used, please login again", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_REUSED");
      case "MISSING":
      default:
        throw new FancyError("Invalid refresh token, please login again", HTTP_STATUS.UNAUTHORIZED, "REFRESH_TOKEN_INVALID");
    }
  }

  const user = await userRepository.findById(record.userId);
  if (!user) {
    await tokenStoreService.revokeFamily(record.family, record.userId);
    throw new FancyError("User no longer exists, please login again", HTTP_STATUS.UNAUTHORIZED, "USER_NOT_FOUND");
  }

  const [accessToken, nextRefresh] = await Promise.all([
    signAndStoreAccessToken(user, record.family),
    issueRefreshToken(user._id.toString(), {
      family: record.family,
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    }),
  ]);

  await tokenStoreService.setRefreshReplacedBy(presentedHash, nextRefresh.tokenHash);

  return {
    user,
    accessToken,
    refreshToken: nextRefresh.token,
    ...getAccessTokenMeta(),
  };
};

export const revokeSessionTokens = async (rawRefreshToken?: string, rawAccessToken?: string): Promise<void> => {
  if (rawAccessToken) {
    const accessHash = hashToken(rawAccessToken);
    const accessRecord = await tokenStoreService.getAccessToken(accessHash).catch(() => null);
    if (accessRecord) {
      await tokenStoreService.revokeFamily(accessRecord.family, accessRecord.userId);
      return;
    }
    await tokenStoreService.deleteAccessToken(accessHash).catch(() => undefined);
  }

  if (rawRefreshToken) {
    const refreshHash = hashToken(rawRefreshToken);
    const refreshRecord = await tokenStoreService.getRefreshToken(refreshHash).catch(() => null);
    if (refreshRecord) {
      await tokenStoreService.revokeFamily(refreshRecord.family, refreshRecord.userId);
      return;
    }
    await tokenStoreService.revokeRefreshToken(refreshHash).catch(() => undefined);
  }
};

export const revokeRefreshToken = async (rawToken?: string): Promise<void> => {
  await revokeSessionTokens(rawToken);
};

export const revokeAllRefreshTokens = async (userId: string): Promise<void> => {
  await tokenStoreService.revokeAllForUser(userId);
};

export const setAuthCookies = (res: Response, tokens: IssuedTokens): void => {
  res.cookie(AUTH_CONSTANTS.ACCESS_COOKIE, tokens.accessToken, buildCookieOptions(AUTH_CONSTANTS.ACCESS_TOKEN_TTL_MS));
  res.cookie(AUTH_CONSTANTS.REFRESH_COOKIE, tokens.refreshToken, buildCookieOptions(AUTH_CONSTANTS.REFRESH_TOKEN_TTL_MS));
};

export const clearAuthCookies = (res: Response): void => {
  const { maxAge: _unused, ...clearOpts } = buildCookieOptions(0);
  res.clearCookie(AUTH_CONSTANTS.ACCESS_COOKIE, clearOpts);
  res.clearCookie(AUTH_CONSTANTS.REFRESH_COOKIE, clearOpts);
};

export const readAccessToken = (req: Request): string | undefined => {
  const fromCookie = req.cookies?.[AUTH_CONSTANTS.ACCESS_COOKIE] as string | undefined;
  if (fromCookie) return fromCookie;

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7);
  }
  return undefined;
};

export const tokenService = {
  getAccessTokenMeta,
  signAndStoreAccessToken,
  verifyAccessToken,
  issueRefreshToken,
  issueTokenPair,
  rotateRefreshToken,
  revokeSessionTokens,
  revokeRefreshToken,
  revokeAllRefreshTokens,
  setAuthCookies,
  clearAuthCookies,
  readAccessToken,
};
