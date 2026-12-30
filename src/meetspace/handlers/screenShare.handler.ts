import type { MeetspaceAckCallback } from "../types/index.js";
import type { MeetspaceHandlerContext } from "../socket/socketHelpers.js";
import { BaseMeetspaceHandler } from "./base.handler.js";
import type { MediaHandler } from "./media.handler.js";

interface ScreenSharePayload {
  room_id?: string;
}

export class ScreenShareHandler extends BaseMeetspaceHandler {
  constructor(context: MeetspaceHandlerContext, private readonly media_handler: MediaHandler) {
    super(context);
  }

  public register(): void {
    this.on("screen:start", (raw_payload, raw_cb) => this.handleStartScreenShare(raw_payload, raw_cb));
    this.on("screen:stop", (raw_payload, raw_cb) => this.handleStopScreenShare(raw_payload, raw_cb));
  }

  private handleStartScreenShare(raw_payload: unknown, raw_cb: unknown): void {
    const payload = raw_payload as ScreenSharePayload;
    const callback = raw_cb as MeetspaceAckCallback<{ active: boolean }> | undefined;
    const { socket, user, room_registry } = this.context;

    const room_id = payload?.room_id?.trim();
    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    const peer = room_registry.getPeer(room_id, socket.id);
    if (!peer) {
      this.ackError(callback, "Peer not found in room", "PEER_NOT_FOUND");
      return;
    }

    if (room_registry.isAnyoneScreenSharing(room_id, socket.id)) {
      this.ackError(callback, "Another participant is already sharing their screen", "SCREEN_SHARE_LOCKED");
      return;
    }

    room_registry.updatePeerMediaState(room_id, socket.id, { is_screen_sharing: true });
    socket.to(room_id).emit("screen:state_changed", {
      room_id,
      peer_id: socket.id,
      user_id: user.user_id,
      name: user.name,
      is_screen_sharing: true,
    });
    this.ackSuccess(callback, { active: true });
  }

  private handleStopScreenShare(raw_payload: unknown, raw_cb: unknown): void {
    const payload = raw_payload as ScreenSharePayload;
    const callback = raw_cb as MeetspaceAckCallback<{ active: boolean }> | undefined;
    const { socket, user, room_registry } = this.context;

    const room_id = payload?.room_id?.trim();
    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    const peer = room_registry.getPeer(room_id, socket.id);
    if (!peer) {
      this.ackError(callback, "Peer not found in room", "PEER_NOT_FOUND");
      return;
    }

    const screen_producers = Array.from(peer.producers.values()).filter(
      (producer) => producer.appData?.media_type === "screen"
    );
    for (const producer of screen_producers) {
      this.media_handler.closePeerProducerAndNotify(room_id, producer.id);
    }

    room_registry.updatePeerMediaState(room_id, socket.id, { is_screen_sharing: false });
    socket.to(room_id).emit("screen:state_changed", {
      room_id,
      peer_id: socket.id,
      user_id: user.user_id,
      name: user.name,
      is_screen_sharing: false,
    });
    this.ackSuccess(callback, { active: false });
  }
}
