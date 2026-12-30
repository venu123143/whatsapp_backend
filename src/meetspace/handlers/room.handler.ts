import type {
  MeetspaceAckCallback,
  MeetspaceCallType,
  RoomJoinResponse,
  RoomRecord,
} from "../types/index.js";
import {
  formatErrorMessage,
  type MeetspaceHandlerContext,
} from "../socket/socketHelpers.js";
import { BaseMeetspaceHandler } from "./base.handler.js";

interface CreateRoomPayload {
  room_id?: string;
  call_type?: MeetspaceCallType;
  password?: string;
}

interface JoinRoomPayload {
  room_id?: string;
  password?: string;
}

interface LeaveRoomPayload {
  room_id?: string;
}

interface ToggleLockPayload {
  room_id?: string;
  is_locked?: boolean;
}

export class RoomHandler extends BaseMeetspaceHandler {
  constructor(context: MeetspaceHandlerContext) {
    super(context);
  }

  public register(): void {
    this.on("room:create", (raw_payload, raw_cb) => this.handleCreateRoom(raw_payload, raw_cb));
    this.on("room:join", (raw_payload, raw_cb) => this.handleJoinRoom(raw_payload, raw_cb));
    this.on("room:leave", (raw_payload, raw_cb) => this.handleLeaveRoom(raw_payload, raw_cb));
    this.on("room:toggle_lock", (raw_payload, raw_cb) => this.handleToggleLock(raw_payload, raw_cb));
  }

  public async leaveRoom(room_id: string): Promise<boolean> {
    const { socket, user, room_registry, recording_adapter, call_lifecycle, namespace, logger } = this.context;

    const existing_peer = room_registry.getPeer(room_id, socket.id);
    if (!existing_peer) {
      return false;
    }

    if (existing_peer.media_state.is_screen_sharing) {
      socket.to(room_id).emit("screen:state_changed", {
        room_id,
        peer_id: socket.id,
        user_id: user.user_id,
        name: user.name,
        is_screen_sharing: false,
      });
    }

    const remove_result = room_registry.removePeer(room_id, socket.id);
    await socket.leave(room_id);

    if (!remove_result) {
      return false;
    }

    if (remove_result.room_closed) {
      if (recording_adapter.isRoomRecording(room_id)) {
        recording_adapter.onRoomEnded(room_id).catch((error: unknown) => {
          logger.error("meetspace", `Recording finalization failed for room=${room_id}`, error);
        });
      }

      const finalized = await call_lifecycle.finalizeCall({
        room_id,
        ended_by: user.user_id,
        reason: "completed",
      });

      if (finalized) {
        namespace.to(room_id).emit("call:ended", {
          room_id,
          call_id: finalized.record.call_id,
          status: finalized.record.status,
          duration_seconds: finalized.record.duration_seconds,
          ended_at: finalized.notification.ended_at,
          ended_by: user.user_id,
          end_reason: finalized.notification.end_reason,
        });
      }
    } else {
      recording_adapter.onPeerRemoved(room_id, socket.id).catch((error: unknown) => {
        logger.error("meetspace", `Recording peer removal failed room=${room_id}`, error);
      });
    }

    socket.to(room_id).emit("room:peer_left", {
      room_id,
      peer_id: socket.id,
      user_id: user.user_id,
    });

    return true;
  }

  private async ensureRoomExists(room_id: string, call_type: MeetspaceCallType, password?: string): Promise<RoomRecord> {
    const existing_room = this.context.room_registry.getRoom(room_id);
    if (existing_room) {
      return existing_room;
    }

    const router = await this.context.mediasoup_manager.createRouter();
    const room = this.context.room_registry.createRoom({
      room_id,
      router,
      call_type,
      host_user_id: this.context.user.user_id,
      password,
    });

    await this.context.recording_adapter.onRoomStarted(room_id, router);
    return room;
  }

  private async handleCreateRoom(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CreateRoomPayload;
    const callback = raw_cb as MeetspaceAckCallback<RoomJoinResponse> | undefined;
    const { socket, user, room_registry } = this.context;

    const room_id = payload?.room_id?.trim();
    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    if (room_registry.hasRoom(room_id)) {
      this.ackError(callback, "Room already exists", "ROOM_EXISTS");
      return;
    }

    try {
      const call_type: MeetspaceCallType = payload.call_type === "audio" ? "audio" : "video";
      const room = await this.ensureRoomExists(room_id, call_type, payload.password);

      const peer = room_registry.addPeer(room_id, socket.id, user);
      if (!peer) {
        this.ackError(callback, "Failed to join created room", "ROOM_JOIN_FAILED");
        return;
      }

      await socket.join(room_id);
      const snapshot = room_registry.buildRoomSnapshot(room_id);
      if (!snapshot) {
        this.ackError(callback, "Failed to snapshot room", "INTERNAL_ERROR");
        return;
      }

      this.ackSuccess(callback, {
        room_id,
        self_id: socket.id,
        rtp_capabilities: room.router.rtpCapabilities,
        room_snapshot: snapshot,
      });
    } catch (error) {
      this.ackError(callback, formatErrorMessage(error, "Failed to create room"), "ROOM_CREATE_FAILED");
    }
  }

  private async handleJoinRoom(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as JoinRoomPayload;
    const callback = raw_cb as MeetspaceAckCallback<RoomJoinResponse> | undefined;
    const { socket, user, config, room_registry, call_lifecycle } = this.context;

    const room_id = payload?.room_id?.trim();
    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    let room = room_registry.getRoom(room_id);
    if (!room) {
      const active_call = await call_lifecycle.findActiveCallByRoom(room_id);
      if (!active_call) {
        this.ackError(callback, "Room does not exist", "ROOM_NOT_FOUND");
        return;
      }
      room = await this.ensureRoomExists(room_id, active_call.call_type);
      room_registry.setActiveCallId(room_id, active_call.call_id);
    }

    if (room.is_locked && room.host_user_id !== user.user_id) {
      this.ackError(callback, "This call room is locked by the host", "ROOM_LOCKED");
      return;
    }

    if (!room_registry.validateRoomPassword(room_id, payload.password)) {
      this.ackError(callback, "Incorrect room password", "INVALID_PASSWORD");
      return;
    }

    if (room.peers.size >= config.max_peers_per_room && !room.peers.has(socket.id)) {
      this.ackError(callback, "Call room has reached maximum participant capacity", "ROOM_FULL");
      return;
    }

    if (room_registry.getPeer(room_id, socket.id)) {
      this.ackError(callback, "Already connected in this room", "ALREADY_IN_ROOM");
      return;
    }

    const added_peer = room_registry.addPeer(room_id, socket.id, user);
    if (!added_peer) {
      this.ackError(callback, "Failed to join room", "ROOM_JOIN_FAILED");
      return;
    }

    await socket.join(room_id);
    const snapshot = room_registry.buildRoomSnapshot(room_id);
    if (!snapshot) {
      this.ackError(callback, "Failed to snapshot room", "INTERNAL_ERROR");
      return;
    }

    this.ackSuccess(callback, {
      room_id,
      self_id: socket.id,
      rtp_capabilities: room.router.rtpCapabilities,
      room_snapshot: snapshot,
    });

    socket.to(room_id).emit("room:peer_joined", {
      room_id,
      peer_id: socket.id,
      user,
      media_state: { ...added_peer.media_state },
    });
  }

  private async handleLeaveRoom(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as LeaveRoomPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ left: boolean }> | undefined;
    const room_id = payload?.room_id?.trim();
    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    const left = await this.leaveRoom(room_id);
    this.ackSuccess(callback, { left });
  }

  private handleToggleLock(raw_payload: unknown, raw_cb: unknown): void {
    const payload = raw_payload as ToggleLockPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ is_locked: boolean }> | undefined;
    const { user, room_registry, namespace } = this.context;

    const room_id = payload?.room_id?.trim();
    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    const room = room_registry.getRoom(room_id);
    if (!room) {
      this.ackError(callback, "Room not found", "ROOM_NOT_FOUND");
      return;
    }

    if (room.host_user_id !== user.user_id) {
      this.ackError(callback, "Only the host can lock or unlock this room", "FORBIDDEN");
      return;
    }

    const next_locked = Boolean(payload.is_locked);
    room_registry.setRoomLocked(room_id, next_locked);
    namespace.to(room_id).emit("room:lock_changed", { room_id, is_locked: next_locked });
    this.ackSuccess(callback, { is_locked: next_locked });
  }
}
