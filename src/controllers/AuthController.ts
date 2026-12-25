import type { Request, Response } from "express";
import { AUTH_CONSTANTS, HTTP_STATUS } from "../constants/index.js";
import { authService } from "../services/auth.service.js";
import { tokenService } from "../services/token.service.js";
import type { SendOtpDto, VerifyOtpDto } from "../types/index.js";
import FancyError from "../utils/FancyError.js";

const SHOULD_CLEAR_COOKIES_CODES = new Set([
  "REFRESH_TOKEN_MISSING",
  "REFRESH_TOKEN_INVALID",
  "REFRESH_TOKEN_REVOKED",
  "REFRESH_TOKEN_REUSED",
  "REFRESH_TOKEN_EXPIRED",
  "USER_NOT_FOUND",
]);

export const sendOtp = async (req: Request, res: Response): Promise<void> => {
  const { mobile } = req.body as SendOtpDto;
  const message = await authService.sendOtp(mobile, req);
  res.setHeader("sessionId", req.sessionID);
  res.status(HTTP_STATUS.OK).json({ success: true, message });
};

export const verifyOtp = async (req: Request, res: Response): Promise<void> => {
  const { otp } = req.body as VerifyOtpDto;
  const sessionId =
    (req.headers.sessionid as string | undefined) ??
    (req.headers.sessionId as string | undefined);

  const { user, tokens } = await authService.verifyOtp(otp, sessionId, req);
  tokenService.setAuthCookies(res, tokens);
  const tokenMeta = tokenService.getAccessTokenMeta();

  res.status(HTTP_STATUS.OK).json({
    success: true,
    message: "User logged in successfully",
    user,
    ...tokenMeta,
  });
};

export const refreshAccessToken = async (req: Request, res: Response): Promise<void> => {
  const presented = req.cookies?.[AUTH_CONSTANTS.REFRESH_COOKIE] as string | undefined;
  try {
    const {
      user,
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      accessTokenExpiresIn,
    } = await authService.refresh(presented, req);

    tokenService.setAuthCookies(res, { accessToken, refreshToken });
    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: "Session refreshed",
      user,
      accessTokenExpiresAt,
      accessTokenExpiresIn,
    });
  } catch (error) {
    if (error instanceof FancyError && error.code && SHOULD_CLEAR_COOKIES_CODES.has(String(error.code))) {
      tokenService.clearAuthCookies(res);
    }
    throw error;
  }
};

export const getCurrentUser = async (req: Request, res: Response): Promise<void> => {
  if (!req.user) {
    throw new FancyError("Not authorized", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_MISSING");
  }
  const expiresAtUnix = req.tokenExpiresAt
    ? Math.floor(new Date(req.tokenExpiresAt).getTime() / 1000)
    : undefined;
  res.status(HTTP_STATUS.OK).json({
    success: true,
    user: req.user,
    ...tokenService.getAccessTokenMeta(expiresAtUnix),
  });
};

export const logoutUser = async (req: Request, res: Response): Promise<void> => {
  const refreshCookie = req.cookies?.[AUTH_CONSTANTS.REFRESH_COOKIE] as string | undefined;
  const accessToken = tokenService.readAccessToken(req);
  await tokenService.revokeSessionTokens(refreshCookie, accessToken);
  tokenService.clearAuthCookies(res);
  res.status(HTTP_STATUS.OK).json({
    success: true,
    message: "User logged out successfully",
  });
};

export const logoutAllDevices = async (req: Request, res: Response): Promise<void> => {
  if (!req.user) {
    throw new FancyError("Not authorized", HTTP_STATUS.UNAUTHORIZED, "ACCESS_TOKEN_MISSING");
  }
  await authService.logoutAllDevices(req.user._id.toString());
  tokenService.clearAuthCookies(res);
  res.status(HTTP_STATUS.OK).json({
    success: true,
    message: "Logged out from all devices",
  });
};
