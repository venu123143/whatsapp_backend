import { AUTH_CONSTANTS } from "../constants/index.js";

export const ACCESS_COOKIE = AUTH_CONSTANTS.ACCESS_COOKIE;
export const REFRESH_COOKIE = AUTH_CONSTANTS.REFRESH_COOKIE;
export const ACCESS_TOKEN_TTL = AUTH_CONSTANTS.ACCESS_TOKEN_TTL;
export const ACCESS_TOKEN_TTL_MS = AUTH_CONSTANTS.ACCESS_TOKEN_TTL_MS;
export const REFRESH_TOKEN_TTL_MS = AUTH_CONSTANTS.REFRESH_TOKEN_TTL_MS;

export * from "../services/token.service.js";
export { tokenService as default } from "../services/token.service.js";
