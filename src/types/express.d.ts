import "express-session";
import type { OtpSessionData } from "./auth.types.js";
import type { IUserDocument } from "./user.types.js";

declare module "express-session" {
  interface SessionData {
    userDetails?: OtpSessionData;
  }
}

declare module "express-serve-static-core" {
  interface Request {
    user?: IUserDocument;
    tokenExpiresAt?: string;
  }
}

export {};
