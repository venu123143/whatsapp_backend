import { AUTH_CONSTANTS } from "../constants/index.js";
import { userRepository } from "../repositories/user.repository.js";
import { tokenService } from "../services/token.service.js";
import type { AuthenticatedSocket } from "../types/index.js";
import { parseCookieHeader } from "../utils/cookieParser.js";

export const SOCKET_AUTH_FAILED = "SOCKET_AUTH_FAILED";

const createSocketAuthError = (message: string): Error & { data: { code: string } } => {
  const error = new Error(message) as Error & { data: { code: string } };
  error.data = { code: SOCKET_AUTH_FAILED };
  return error;
};

export const socketMiddleware = async (
  socket: AuthenticatedSocket,
  next: (err?: Error) => void
): Promise<void> => {
  const cookies = parseCookieHeader(socket.handshake.headers.cookie);
  const authToken = socket.handshake.auth?.token as string | undefined;
  const accessToken = cookies[AUTH_CONSTANTS.ACCESS_COOKIE] || authToken;

  if (!accessToken) {
    next(createSocketAuthError("Socket connection failed, no access token."));
    return;
  }

  try {
    const decoded = tokenService.verifyAccessToken(accessToken);
    const user = await userRepository.findById(decoded._id);
    if (!user) {
      next(createSocketAuthError("Socket connection failed, user not found."));
      return;
    }
    socket.user = user;
    next();
  } catch {
    next(createSocketAuthError("Socket connection failed, token expired. Try again."));
  }
};
