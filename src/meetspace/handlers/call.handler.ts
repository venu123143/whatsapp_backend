import type { FinalizedCallInfo, InitiateCallInput } from "../services/callLifecycle.service.js";
import type {
  ActiveCallSummary,
  CallEndedPayload,
  MeetspaceAckCallback,
  MeetspaceCallStatus,
  MeetspaceCallType,
  MeetspaceEndReason,
  PeerMediaState,
} from "../types/index.js";
import {
  getUserInboxRoom,
  type MeetspaceHandlerContext,
} from "../socket/socketHelpers.js";
import { BaseMeetspaceHandler } from "./base.handler.js";

interface CallInitiatePayload {
  room_id?: string;
  target_user_ids?: string[];
  call_type?: MeetspaceCallType;
  title?: string;
  is_group_call?: boolean;
}

interface CallTargetPayload {
  room_id?: string;
  call_id?: string;
}

interface CallEndPayload {
  room_id?: string;
  call_id?: string;
  reason?: MeetspaceEndReason;
}

interface CallInvitePayload {
  room_id?: string;
  call_id?: string;
  user_ids?: string[];
}

interface CallMediaStateUpdatePayload {
  room_id?: string;
  patch?: Partial<Pick<PeerMediaState, "is_audio_muted" | "is_video_muted" | "is_hand_raised">>;
}

export class CallHandler extends BaseMeetspaceHandler {
  constructor(context: MeetspaceHandlerContext) {
    super(context);
  }

  public register(): void {
    this.on("call:initiate", (raw_payload, raw_cb) => this.handleInitiateCall(raw_payload, raw_cb));
    this.on("call:accept", (raw_payload, raw_cb) => this.handleAcceptCall(raw_payload, raw_cb));
    this.on("call:reject", (raw_payload, raw_cb) => this.handleRejectCall(raw_payload, raw_cb));
    this.on("call:busy", (raw_payload, raw_cb) => this.handleBusyCall(raw_payload, raw_cb));
    this.on("call:cancel", (raw_payload, raw_cb) => this.handleCancelCall(raw_payload, raw_cb));
    this.on("call:end", (raw_payload, raw_cb) => this.handleEndCall(raw_payload, raw_cb));
    this.on("call:invite", (raw_payload, raw_cb) => this.handleInviteUsers(raw_payload, raw_cb));
    this.on("call:media_state", (raw_payload, raw_cb) => this.handleMediaState(raw_payload, raw_cb));
  }

  private emitIncomingToUsers(target_user_ids: string[], call_summary: ActiveCallSummary, title?: string): void {
    for (const target_user_id of target_user_ids) {
      if (target_user_id === this.context.user.user_id) continue;
      this.context.namespace.to(getUserInboxRoom(target_user_id)).emit("call:incoming", {
        call: call_summary,
        caller: this.context.user,
        title,
      });
    }
  }

  private emitCallEnded(room_id: string, target_user_ids: string[], payload: CallEndedPayload): void {
    this.context.namespace.to(room_id).emit("call:ended", { room_id, ...payload });
    for (const user_id of target_user_ids) {
      this.context.namespace.to(getUserInboxRoom(user_id)).emit("call:ended", { room_id, ...payload });
    }
  }

  private handleCallTimeout(room_id: string, finalized: FinalizedCallInfo): void {
    const call_ended_payload: CallEndedPayload = {
      call_id: finalized.record.call_id,
      status: finalized.record.status,
      duration_seconds: finalized.record.duration_seconds,
      ended_at: finalized.notification.ended_at,
      ended_by: null,
      end_reason: "timeout",
    };

    this.context.namespace.to(room_id).emit("call:missed", { room_id, call_id: finalized.record.call_id, ended_at: finalized.notification.ended_at });
    this.emitCallEnded(room_id, finalized.record.invited_user_ids, call_ended_payload);
  }

  private async handleInitiateCall(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CallInitiatePayload;
    const callback = raw_cb as MeetspaceAckCallback<ActiveCallSummary> | undefined;
    const { socket, user, room_registry, call_lifecycle } = this.context;

    const room_id = payload?.room_id?.trim();
    const target_user_ids = Array.isArray(payload?.target_user_ids)
      ? payload.target_user_ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];

    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    const call_type: MeetspaceCallType = payload?.call_type === "audio" ? "audio" : "video";
    const initiate_input: InitiateCallInput = {
      room_id,
      caller_id: user.user_id,
      target_user_ids,
      call_type,
      title: payload?.title,
      is_group_call: payload?.is_group_call,
    };

    const call_summary = await call_lifecycle.initiateCall(initiate_input, (finalized) => this.handleCallTimeout(room_id, finalized));

    room_registry.setActiveCallId(room_id, call_summary.call_id);
    await socket.join(room_id);
    this.emitIncomingToUsers(call_summary.invited_user_ids, call_summary, payload?.title);
    this.ackSuccess(callback, call_summary);
  }

  private async handleAcceptCall(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CallTargetPayload;
    const callback = raw_cb as MeetspaceAckCallback<ActiveCallSummary> | undefined;
    const { socket, user, namespace, room_registry, call_lifecycle } = this.context;

    const room_id = payload?.room_id?.trim();
    const call_id = payload?.call_id?.trim();
    if (!room_id || !call_id) {
      this.ackError(callback, "room_id and call_id are required", "VALIDATION_ERROR");
      return;
    }

    const accepted_summary = await call_lifecycle.acceptCall(call_id, user.user_id);
    if (!accepted_summary) {
      this.ackError(callback, "Call is no longer active", "CALL_INACTIVE");
      return;
    }

    await socket.join(room_id);
    room_registry.setActiveCallId(room_id, call_id);

    namespace.to(room_id).emit("call:accepted", {
      room_id,
      call_id,
      user,
      answered_at: accepted_summary.answered_at ?? new Date().toISOString(),
    });

    this.ackSuccess(callback, accepted_summary);
  }

  private async handleRejectCall(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CallTargetPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ status: MeetspaceCallStatus }> | undefined;
    const { socket, user, call_lifecycle } = this.context;

    const room_id = payload?.room_id?.trim();
    const call_id = payload?.call_id?.trim();
    if (!room_id || !call_id) {
      this.ackError(callback, "room_id and call_id are required", "VALIDATION_ERROR");
      return;
    }

    const active_call = await call_lifecycle.findActiveCallByRoom(room_id);
    if (!active_call || active_call.call_id !== call_id) {
      this.ackError(callback, "Call is no longer active", "CALL_INACTIVE");
      return;
    }

    if (active_call.is_group_call) {
      socket.to(room_id).emit("call:rejected", {
        room_id,
        call_id,
        user_id: user.user_id,
        status: "rejected",
      });
      this.ackSuccess(callback, { status: "rejected" });
      return;
    }

    const finalized = await call_lifecycle.finalizeCall({
      call_id,
      room_id,
      ended_by: user.user_id,
      reason: "rejected",
    });

    if (finalized) {
      this.emitCallEnded(room_id, [active_call.caller_id, ...active_call.invited_user_ids], {
        call_id: finalized.record.call_id,
        status: finalized.record.status,
        duration_seconds: finalized.record.duration_seconds,
        ended_at: finalized.notification.ended_at,
        ended_by: user.user_id,
        end_reason: "rejected",
      });
    }

    this.ackSuccess(callback, { status: finalized?.record.status ?? "rejected" });
  }

  private async handleBusyCall(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CallTargetPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ status: MeetspaceCallStatus }> | undefined;
    const { socket, user, call_lifecycle } = this.context;

    const room_id = payload?.room_id?.trim();
    const call_id = payload?.call_id?.trim();
    if (!room_id || !call_id) {
      this.ackError(callback, "room_id and call_id are required", "VALIDATION_ERROR");
      return;
    }

    const active_call = await call_lifecycle.findActiveCallByRoom(room_id);
    socket.to(room_id).emit("call:busy", { room_id, call_id, user_id: user.user_id });

    if (active_call && !active_call.is_group_call) {
      const finalized = await call_lifecycle.finalizeCall({
        call_id,
        room_id,
        ended_by: user.user_id,
        reason: "busy",
      });
      if (finalized) {
        this.emitCallEnded(room_id, [active_call.caller_id, ...active_call.invited_user_ids], {
          call_id: finalized.record.call_id,
          status: finalized.record.status,
          duration_seconds: finalized.record.duration_seconds,
          ended_at: finalized.notification.ended_at,
          ended_by: user.user_id,
          end_reason: "busy",
        });
      }
      this.ackSuccess(callback, { status: finalized?.record.status ?? "busy" });
      return;
    }

    this.ackSuccess(callback, { status: "busy" });
  }

  private async handleCancelCall(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CallTargetPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ status: MeetspaceCallStatus }> | undefined;
    const { user, room_registry, call_lifecycle } = this.context;

    const room_id = payload?.room_id?.trim();
    const call_id = payload?.call_id?.trim();
    if (!room_id || !call_id) {
      this.ackError(callback, "room_id and call_id are required", "VALIDATION_ERROR");
      return;
    }

    const finalized = await call_lifecycle.finalizeCall({
      call_id,
      room_id,
      ended_by: user.user_id,
      reason: "cancelled",
    });

    if (finalized) {
      this.emitCallEnded(room_id, finalized.record.invited_user_ids, {
        call_id: finalized.record.call_id,
        status: finalized.record.status,
        duration_seconds: finalized.record.duration_seconds,
        ended_at: finalized.notification.ended_at,
        ended_by: user.user_id,
        end_reason: "cancelled",
      });
    }

    room_registry.closeRoom(room_id);
    this.ackSuccess(callback, { status: finalized?.record.status ?? "cancelled" });
  }

  private async handleEndCall(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CallEndPayload;
    const callback = raw_cb as MeetspaceAckCallback<{
      call_id: string;
      status: MeetspaceCallStatus;
      duration_seconds: number;
    }> | undefined;
    const { user, logger, room_registry, call_lifecycle, recording_adapter } = this.context;

    const room_id = payload?.room_id?.trim();
    if (!room_id) {
      this.ackError(callback, "room_id is required", "VALIDATION_ERROR");
      return;
    }

    const finalized = await call_lifecycle.finalizeCall({
      call_id: payload.call_id,
      room_id,
      ended_by: user.user_id,
      reason: payload.reason ?? "completed",
    });

    if (recording_adapter.isRoomRecording(room_id)) {
      await recording_adapter.onRoomEnded(room_id).catch((error: unknown) => {
        logger.error("meetspace", `Recording stop error room=${room_id}`, error);
      });
    }

    room_registry.closeRoom(room_id);

    if (!finalized) {
      this.ackError(callback, "No active call found for room", "CALL_NOT_FOUND");
      return;
    }

    this.emitCallEnded(room_id, [finalized.record.caller_id, ...finalized.record.invited_user_ids], {
      call_id: finalized.record.call_id,
      status: finalized.record.status,
      duration_seconds: finalized.record.duration_seconds,
      ended_at: finalized.notification.ended_at,
      ended_by: user.user_id,
      end_reason: finalized.notification.end_reason,
    });

    this.ackSuccess(callback, {
      call_id: finalized.record.call_id,
      status: finalized.record.status,
      duration_seconds: finalized.record.duration_seconds,
    });
  }

  private async handleInviteUsers(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CallInvitePayload;
    const callback = raw_cb as MeetspaceAckCallback<{ invited_user_ids: string[] }> | undefined;
    const { call_lifecycle } = this.context;

    const room_id = payload?.room_id?.trim();
    const call_id = payload?.call_id?.trim();
    const user_ids = Array.isArray(payload?.user_ids)
      ? payload.user_ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];

    if (!room_id || !call_id || user_ids.length === 0) {
      this.ackError(callback, "room_id, call_id, and user_ids are required", "VALIDATION_ERROR");
      return;
    }

    const updated_call = await call_lifecycle.inviteUsers(call_id, user_ids);
    if (!updated_call) {
      this.ackError(callback, "Call is no longer active", "CALL_INACTIVE");
      return;
    }

    const summary: ActiveCallSummary = {
      call_id: updated_call.call_id,
      room_id: updated_call.room_id,
      call_type: updated_call.call_type,
      is_group_call: updated_call.is_group_call,
      status: updated_call.status,
      caller_id: updated_call.caller_id,
      invited_user_ids: updated_call.invited_user_ids,
      joined_user_ids: updated_call.joined_user_ids,
      started_at: updated_call.started_at.toISOString(),
      answered_at: updated_call.answered_at ? updated_call.answered_at.toISOString() : null,
    };

    this.emitIncomingToUsers(user_ids, summary, updated_call.title);
    this.ackSuccess(callback, { invited_user_ids: updated_call.invited_user_ids });
  }

  private handleMediaState(raw_payload: unknown, raw_cb: unknown): void {
    const payload = raw_payload as CallMediaStateUpdatePayload;
    const callback = raw_cb as MeetspaceAckCallback<PeerMediaState> | undefined;
    const { socket, user, room_registry } = this.context;

    const room_id = payload?.room_id?.trim();
    if (!room_id || !payload?.patch) {
      this.ackError(callback, "room_id and patch are required", "VALIDATION_ERROR");
      return;
    }

    const next_state = room_registry.updatePeerMediaState(room_id, socket.id, {
      ...(typeof payload.patch.is_audio_muted === "boolean"
        ? { is_audio_muted: payload.patch.is_audio_muted }
        : {}),
      ...(typeof payload.patch.is_video_muted === "boolean"
        ? { is_video_muted: payload.patch.is_video_muted }
        : {}),
      ...(typeof payload.patch.is_hand_raised === "boolean"
        ? { is_hand_raised: payload.patch.is_hand_raised }
        : {}),
    });

    if (!next_state) {
      this.ackError(callback, "Peer not found in room", "PEER_NOT_FOUND");
      return;
    }

    socket.to(room_id).emit("call:media_state", {
      room_id,
      peer_id: socket.id,
      user_id: user.user_id,
      media_state: next_state,
    });

    this.ackSuccess(callback, next_state);
  }
}
