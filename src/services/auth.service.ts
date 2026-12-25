import type { Request } from "express";
import { v4 as uuidv4 } from "uuid";
import { HTTP_STATUS } from "../constants/index.js";
import { userRepository } from "../repositories/user.repository.js";
import type { AuthSessionResult, RotateRefreshResult } from "../types/index.js";
import FancyError from "../utils/FancyError.js";
import { otpService } from "./otp.service.js";
import { getSession, removeSession, saveSession } from "./session.service.js";
import { tokenService } from "./token.service.js";

export const authService = {
  sendOtp: async (mobile: string, req: Request): Promise<string> => {
    const sentAtUnix = Math.floor(Date.now() / 1000);
    req.session.userDetails = { sentAt: sentAtUnix, mobile };
    await saveSession(req);
    await otpService.sendCode(mobile);
    return `Verification code sent to ${mobile}. Valid for the next 10 mins.`;
  },

  verifyOtp: async (otpDigits: Array<string | number>, sessionId: string | undefined, req: Request): Promise<AuthSessionResult> => {
    const sessionData = await getSession(sessionId ?? "");
    const userDetails = sessionData?.userDetails;
    if (!userDetails) {
      throw new FancyError("OTP incorrect or timeout, try again.", HTTP_STATUS.FORBIDDEN);
    }

    const code = otpDigits.join("").replace(/,/g, "").trim();
    const isVerified = await otpService.verifyCode(userDetails.mobile, code);
    if (!isVerified) {
      throw new FancyError("OTP incorrect or timeout, try again.", HTTP_STATUS.FORBIDDEN);
    }

    let user = await userRepository.findByMobile(userDetails.mobile);
    if (!user) {
      user = await userRepository.create({
        mobile: userDetails.mobile,
        socket_id: uuidv4(),
      });
    }

    const tokens = await tokenService.issueTokenPair(user, req);
    if (sessionId) {
      await removeSession(sessionId);
    }

    return { user, tokens };
  },

  refresh: (rawRefreshToken: string | undefined, req: Request): Promise<RotateRefreshResult> =>
    tokenService.rotateRefreshToken(rawRefreshToken, req),

  logout: (rawRefreshToken?: string): Promise<void> =>
    tokenService.revokeRefreshToken(rawRefreshToken),

  logoutAllDevices: (userId: string): Promise<void> =>
    tokenService.revokeAllRefreshTokens(userId),
};
