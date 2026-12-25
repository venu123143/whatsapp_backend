import axios from "axios";
import { env } from "../config/env.js";
import { HTTP_STATUS } from "../constants/index.js";
import userHelper from "../helpers/user.helper.js";
import FancyError from "../utils/FancyError.js";
import { logger } from "../utils/logger.js";

const providerUnavailableError = (): FancyError =>
  new FancyError(
    "Verification service is temporarily unavailable, please try again",
    HTTP_STATUS.SERVICE_UNAVAILABLE,
    "OTP_PROVIDER_UNAVAILABLE"
  );

export const otpService = {
  sendCode: async (mobile: string): Promise<boolean> => {
    try {
      await axios.post(
        `${env.otpProviderUrl}/mobile-signin`,
        { mobileNumber: userHelper.formatMobileNumber(mobile) },
        { timeout: env.otpTimeoutMs }
      );
      return true;
    } catch (error) {
      const axiosErr = error as { message?: string; response?: unknown };
      logger.error("otp", `send failed: ${axiosErr.message}`);
      if (!axiosErr.response) throw providerUnavailableError();
      return false;
    }
  },

  verifyCode: async (mobile: string, otp: string): Promise<boolean> => {
    try {
      const res = await axios.post<{ data?: unknown }>(
        `${env.otpProviderUrl}/verify-otp`,
        {
          otp,
          mobileNumber: userHelper.formatMobileNumber(mobile),
          name: mobile,
        },
        { timeout: env.otpTimeoutMs }
      );
      return Boolean(res?.data);
    } catch (error) {
      const axiosErr = error as { message?: string; response?: unknown };
      logger.error("otp", `verify failed: ${axiosErr.message}`);
      if (!axiosErr.response) throw providerUnavailableError();
      return false;
    }
  },
};
