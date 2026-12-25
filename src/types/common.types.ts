export interface ApiSuccessResponse<T = unknown> {
  success: true;
  message: string;
  data?: T;
}

export interface ApiErrorResponse {
  success: false;
  title: string;
  message: string;
  code?: string;
  statusCode: number;
}

export interface PaginationQuery {
  page: number;
  limit: number;
  skip: number;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export type HttpStatusCode = 200 | 201 | 204 | 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503;

export type ErrorCode =
  | "ACCESS_TOKEN_MISSING"
  | "ACCESS_TOKEN_EXPIRED"
  | "ACCESS_TOKEN_INVALID"
  | "REFRESH_TOKEN_MISSING"
  | "REFRESH_TOKEN_INVALID"
  | "REFRESH_TOKEN_REVOKED"
  | "REFRESH_TOKEN_REUSED"
  | "REFRESH_TOKEN_CONCURRENT"
  | "REFRESH_TOKEN_EXPIRED"
  | "USER_NOT_FOUND"
  | "VALIDATION_ERROR"
  | "OTP_PROVIDER_UNAVAILABLE"
  | "SESSION_STORE_UNAVAILABLE"
  | "SOCKET_AUTH_FAILED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UPLOAD_ERROR"
  | "INTERNAL_ERROR";

export type Nullable<T> = T | null;
