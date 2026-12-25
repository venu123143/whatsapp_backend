import crypto from "crypto";
import type { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { AUTH_CONSTANTS, HTTP_STATUS } from "../constants/index.js";
import { refreshTokenRepository } from "../repositories/refreshToken.repository.js";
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

const getSecretKey = (): jwt.Secret => {
  if (!env.secretKey) {
    throw new FancyError(
      "SECRET_KEY is not configured on the server",
      HTTP_STATUS.INTERNAL_ERROR,
      "INTERNAL_ERROR"
    );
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

export const signAccessToken = (user: IUserDocument): string =>
  jwt.sign({ _id: user._id.toString(), type: "access" }, getSecretKey(), {
    expiresIn: AUTH_CONSTANTS.ACCESS_TOKEN_TTL,
  });

export const verifyAccessToken = (token: string): AccessTokenPayload => {
  const decoded = jwt.verify(token, getSecretKey()) as AccessTokenPayload;
  if (decoded.type !== "access" || !decoded._id) {
    throw new FancyError(
      "Invalid access token type",
      HTTP_STATUS.UNAUTHORIZED,
      "ACCESS_TOKEN_INVALID"
    );
  }
  return decoded;
};

export const issueRefreshToken = async (
  userId: string,
  context: TokenIssueContext = {}
): Promise<string> => {
  const token = crypto.randomBytes(64).toString("hex");
  await refreshTokenRepository.create({
    user: userId,
    tokenHash: hashToken(token),
    family: context.family ?? crypto.randomUUID(),
    expiresAt: new Date(Date.now() + AUTH_CONSTANTS.REFRESH_TOKEN_TTL_MS),
    userAgent: context.userAgent,
    ip: context.ip,
  });
  return token;
};

export const issueTokenPair = async (
  user: IUserDocument,
  req: Request
): Promise<IssuedTokens> => ({
  accessToken: signAccessToken(user),
  refreshToken: await issueRefreshToken(user._id.toString(), {
    userAgent: req.headers["user-agent"],
    ip: req.ip,
  }),
});

export const rotateRefreshToken = async (
  rawToken: string | undefined,
  req: Request
): Promise<RotateRefreshResult> => {
  if (!rawToken) {
    throw new FancyError(
      "No refresh token provided, please login again",
      HTTP_STATUS.UNAUTHORIZED,
      "REFRESH_TOKEN_MISSING"
    );
  }

  const presentedHash = hashToken(rawToken);
  const claimed = await refreshTokenRepository.claimForRotation(presentedHash);

  if (!claimed) {
    const existing = await refreshTokenRepository.findByHash(presentedHash);
    if (!existing) {
      throw new FancyError(
        "Invalid refresh token, please login again",
        HTTP_STATUS.UNAUTHORIZED,
        "REFRESH_TOKEN_INVALID"
      );
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new FancyError(
        "Refresh token expired, please login again",
        HTTP_STATUS.UNAUTHORIZED,
        "REFRESH_TOKEN_EXPIRED"
      );
    }

    if (existing.revokedAt) {
      throw new FancyError(
        "Session has been revoked, please login again",
        HTTP_STATUS.UNAUTHORIZED,
        "REFRESH_TOKEN_REVOKED"
      );
    }

    if (existing.usedAt) {
      const elapsedSinceUse = Date.now() - existing.usedAt.getTime();
      if (elapsedSinceUse <= AUTH_CONSTANTS.REFRESH_REUSE_GRACE_MS) {
        throw new FancyError(
          "Session is already being refreshed",
          HTTP_STATUS.CONFLICT,
          "REFRESH_TOKEN_CONCURRENT"
        );
      }

      // Reuse outside grace window indicates potential token theft: revoke entire family.
      await refreshTokenRepository.revokeFamily(existing.family);
      throw new FancyError(
        "Refresh token already used, please login again",
        HTTP_STATUS.UNAUTHORIZED,
        "REFRESH_TOKEN_REUSED"
      );
    }

    throw new FancyError(
      "Unable to refresh session, please login again",
      HTTP_STATUS.UNAUTHORIZED,
      "REFRESH_TOKEN_INVALID"
    );
  }

  const user = await userRepository.findById(claimed.user);
  if (!user) {
    await refreshTokenRepository.revokeFamily(claimed.family);
    throw new FancyError(
      "User no longer exists, please login again",
      HTTP_STATUS.UNAUTHORIZED,
      "USER_NOT_FOUND"
    );
  }

  const refreshToken = await issueRefreshToken(user._id.toString(), {
    family: claimed.family,
    userAgent: req.headers["user-agent"],
    ip: req.ip,
  });

  await refreshTokenRepository.setReplacedByHash(claimed._id, hashToken(refreshToken));
  const accessToken = signAccessToken(user);

  return {
    user,
    accessToken,
    refreshToken,
    ...getAccessTokenMeta(),
  };
};

export const revokeRefreshToken = async (rawToken?: string): Promise<void> => {
  if (!rawToken) return;
  await refreshTokenRepository.revokeByHash(hashToken(rawToken));
};

export const revokeAllRefreshTokens = async (userId: string): Promise<void> => {
  await refreshTokenRepository.revokeAllForUser(userId);
};

export const setAuthCookies = (res: Response, tokens: IssuedTokens): void => {
  res.cookie(
    AUTH_CONSTANTS.ACCESS_COOKIE,
    tokens.accessToken,
    buildCookieOptions(AUTH_CONSTANTS.ACCESS_TOKEN_TTL_MS)
  );
  res.cookie(
    AUTH_CONSTANTS.REFRESH_COOKIE,
    tokens.refreshToken,
    buildCookieOptions(AUTH_CONSTANTS.REFRESH_TOKEN_TTL_MS)
  );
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
  signAccessToken,
  verifyAccessToken,
  issueRefreshToken,
  issueTokenPair,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllRefreshTokens,
  setAuthCookies,
  clearAuthCookies,
  readAccessToken,
};
