import type { IUserDocument } from "./user.types.js";

export interface AccessTokenPayload {
  _id: string;
  type: "access";
  iat: number;
  exp: number;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AccessTokenMeta {
  accessTokenExpiresAt: string;
  accessTokenExpiresIn: number;
}

export interface RotateRefreshResult extends IssuedTokens, AccessTokenMeta {
  user: IUserDocument;
}

export interface OtpSessionData {
  sentAt: number;
  mobile: string;
  otp?: string;
}

export interface TokenIssueContext {
  family?: string;
  userAgent?: string;
  ip?: string;
}

export interface AuthSessionResult {
  user: IUserDocument;
  tokens: IssuedTokens;
}

export interface SendOtpDto {
  mobile: string;
}

export interface VerifyOtpDto {
  otp: Array<string | number>;
}
