import type { Namespace, Socket } from "socket.io";
import type {
  CallAnswerRelayPayload,
  CallMediaStatePayload,
  CallOfferRelayPayload,
  CallSignalAnswerPayload,
  CallSignalCandidatePayload,
  CallSignalOfferPayload,
  CallSignalStopPayload,
  CallStopRelayPayload,
} from "./call.types.js";
import type { AggregatedConnection, CreateConnectionInfo } from "./connection.types.js";
import type {
  ClientMessagePayload,
  ConnectionType,
  DeleteMessagePayload,
  EditMessagePayload,
  MessageReaction,
  ReactMessagePayload,
  RoomMessagesQuery,
  SerializedChatMessage,
} from "./message.types.js";
import type { IUserDocument } from "./user.types.js";

export interface SocketAckResponse<T = Record<string, unknown>> {
  success?: boolean | string;
  status?: boolean;
  error?: string;
  message?: string;
  data?: T;
}

export interface TypingPayload {
  room_id: string;
}

export interface OnlineStatusQuery {
  room_id: string;
  user_id?: string | null;
}

export interface OnlineStatusResult {
  room_id: string;
  user_id?: string | null;
  online_status: boolean;
  lastSeen: string | null;
}

export interface UpdateSeenItem {
  _id?: string;
  room_id?: string;
  date?: string;
  sender?: { id?: string };
  senderId?: string;
}

export interface MessageDeliveredPayload {
  room_id: string;
  messageIds: string[];
}

export interface ClientToServerChatEvents {
  create_connection: (
    userIds: string[],
    connType: ConnectionType,
    connectionInfo: CreateConnectionInfo | null,
    callback?: (res: SocketAckResponse & { connection?: unknown }) => void
  ) => void;
  online_status: (
    data: OnlineStatusQuery,
    callback?: (res: OnlineStatusResult) => void
  ) => void;
  send_message: (
    data: ClientMessagePayload,
    callback?: (res: SerializedChatMessage | SocketAckResponse) => void
  ) => void;
  edit_message: (
    data: EditMessagePayload,
    callback?: (res: SerializedChatMessage | SocketAckResponse) => void
  ) => void;
  delete_message: (
    data: DeleteMessagePayload,
    callback?: (res: SerializedChatMessage | SocketAckResponse) => void
  ) => void;
  react_message: (
    data: ReactMessagePayload,
    callback?: (res: SocketAckResponse<{ _id: string; room_id: string; reactions: MessageReaction[] }>) => void
  ) => void;
  get_all_messages: (
    _input: unknown,
    callback?: (res: { status: boolean; connections?: AggregatedConnection[]; error?: string }) => void
  ) => void;
  get_room_messages: (
    query: RoomMessagesQuery,
    callback?: (res: {
      status: boolean;
      room_id?: string;
      messages?: SerializedChatMessage[];
      nextCursor?: string | null;
      hasMore?: boolean;
      error?: string;
    }) => void
  ) => void;
  create_group: (
    group: unknown,
    callback?: (res: SocketAckResponse) => void
  ) => void;
  update_seen: (
    payload: UpdateSeenItem[] | { room_id: string; messageIds?: string[] },
    callback?: (res: SocketAckResponse) => void
  ) => void;
  message_delivered: (
    payload: MessageDeliveredPayload,
    callback?: (res: SocketAckResponse) => void
  ) => void;
  typing_start: (payload: TypingPayload) => void;
  typing_stop: (payload: TypingPayload) => void;
  join_room: (roomIds: string | string[], callback?: (res: SocketAckResponse) => void) => void;
}

export interface ServerToClientChatEvents {
  recieve_message: (message: SerializedChatMessage) => void;
  update_msg: (message: SerializedChatMessage) => void;
  delete_msg: (message: SerializedChatMessage) => void;
  new_connection: (connection: unknown) => void;
  update_view: (payload: {
    room_id: string;
    messageIds: string[];
    seenBy: string;
    seenAt: string;
  }) => void;
  message_delivered_update: (payload: {
    room_id: string;
    messageIds: string[];
    deliveredAt: string;
  }) => void;
  message_reaction: (payload: {
    _id: string;
    room_id: string;
    reactions: MessageReaction[];
  }) => void;
  user_typing: (payload: {
    room_id: string;
    userId: string;
    userName?: string;
    isTyping: boolean;
  }) => void;
  user_presence: (payload: {
    userId: string;
    online_status: boolean;
    lastSeen: string | null;
  }) => void;
  call_log_updated: (payload: {
    callId: string;
    roomId: string;
    status: string;
    callDuration: number;
    endedAt: string;
  }) => void;
}

export interface ClientToServerCallEvents {
  join_room: (
    roomIds: string | string[],
    callback?: (res: SocketAckResponse) => void
  ) => void;
  leave_room: (
    roomId: string,
    callback?: (res: SocketAckResponse) => void
  ) => void;
  "call-offer": (
    data: CallSignalOfferPayload,
    callback?: (res: SocketAckResponse<{ callId: string; status: string }>) => void
  ) => void;
  "call-answer": (
    data: CallSignalAnswerPayload,
    callback?: (res: SocketAckResponse<{ callId: string | null; answeredAt: string }>) => void
  ) => void;
  "ice-candidate-offer": (data: CallSignalCandidatePayload) => void;
  "ice-candidate-answer": (data: CallSignalCandidatePayload) => void;
  "stop-call": (
    data: CallSignalStopPayload,
    callback?: (res: SocketAckResponse<{ callId: string | null; callDuration: number; status: string | null }>) => void
  ) => void;
  "reject-call": (
    data: CallSignalStopPayload,
    callback?: (res: SocketAckResponse<{ callId: string | null; status: string | null }>) => void
  ) => void;
  "call-busy": (data: { to: string; callId?: string }) => void;
  "call-media-state": (data: CallMediaStatePayload) => void;
}

export interface ServerToClientCallEvents {
  "call-offer": (payload: CallOfferRelayPayload) => void;
  "call-answer": (payload: CallAnswerRelayPayload) => void;
  "ice-candidate-offer": (payload: { candidate: Record<string, unknown>; from: string; callId?: string }) => void;
  "ice-candidate-answer": (payload: { candidate: Record<string, unknown>; from: string; callId?: string }) => void;
  "stop-call": (payload: CallStopRelayPayload) => void;
  "call-busy": (payload: { from: string; callId?: string; userId: string }) => void;
  "call-media-state": (payload: CallMediaStatePayload & { from: string; userId: string }) => void;
  "call-missed": (payload: { from: string; callId: string; endedAt: string }) => void;
}

export type ChatSocket = Socket<
  ClientToServerChatEvents,
  ServerToClientChatEvents,
  Record<string, never>,
  Record<string, unknown>
> & {
  user?: IUserDocument;
};

export type CallsSocket = Socket<
  ClientToServerCallEvents,
  ServerToClientCallEvents,
  Record<string, never>,
  Record<string, unknown>
> & {
  user?: IUserDocument;
};

export type ChatNamespace = Namespace<
  ClientToServerChatEvents,
  ServerToClientChatEvents
>;

export type CallsNamespace = Namespace<
  ClientToServerCallEvents,
  ServerToClientCallEvents
>;

export interface AuthenticatedSocket extends Socket {
  user?: IUserDocument;
}
