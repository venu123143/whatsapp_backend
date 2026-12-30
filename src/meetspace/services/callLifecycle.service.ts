import type { ICallPersistenceAdapter } from "../adapters/callPersistence.adapter.js";
import { TERMINAL_CALL_STATUSES } from "../constants/meetspace.constants.js";
import type {
  ActiveCallSummary,
  CallLogNotification,
  MeetspaceCallRecord,
  MeetspaceCallStatus,
  MeetspaceCallType,
  MeetspaceEndReason,
  MeetspaceLogger,
} from "../types/index.js";

export interface InitiateCallInput {
  room_id: string;
  caller_id: string;
  target_user_ids: string[];
  call_type: MeetspaceCallType;
  title?: string;
  is_group_call?: boolean;
}

export interface FinalizedCallInfo {
  record: MeetspaceCallRecord;
  notification: CallLogNotification;
}

export type OnCallTimeoutCallback = (result: FinalizedCallInfo) => void;

const toActiveSummary = (record: MeetspaceCallRecord): ActiveCallSummary => ({
  call_id: record.call_id,
  room_id: record.room_id,
  call_type: record.call_type,
  is_group_call: record.is_group_call,
  status: record.status,
  caller_id: record.caller_id,
  invited_user_ids: record.invited_user_ids,
  joined_user_ids: record.joined_user_ids,
  started_at: record.started_at.toISOString(),
  answered_at: record.answered_at ? record.answered_at.toISOString() : null,
});

const computeDurationSeconds = (answered_at: Date | null, ended_at: Date): number => {
  if (!answered_at) return 0;
  return Math.max(0, Math.round((ended_at.getTime() - answered_at.getTime()) / 1000));
};

const resolveFinalStatus = (has_answered: boolean, reason: MeetspaceEndReason): MeetspaceCallStatus => {
  if (has_answered) return "completed";
  if (reason === "rejected") return "rejected";
  if (reason === "cancelled") return "cancelled";
  if (reason === "busy") return "busy";
  if (reason === "error") return "failed";
  return "missed";
};

/**
 * Orchestrates WhatsApp-style call lifecycle transitions (ringing, accept, reject,
 * busy, cancel, timeout, invite, end) using an injected persistence adapter.
 */
export class CallLifecycleService {
  private readonly ring_timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly persistence: ICallPersistenceAdapter, private readonly logger: MeetspaceLogger, private readonly ring_timeout_ms: number, private readonly onCallUpdated?: (notification: CallLogNotification) => void) {}

  public async initiateCall(input: InitiateCallInput, on_timeout: OnCallTimeoutCallback): Promise<ActiveCallSummary> {
    const unique_targets = Array.from(
      new Set(input.target_user_ids.filter((id) => Boolean(id) && id !== input.caller_id))
    );
    const is_group_call = Boolean(input.is_group_call) || unique_targets.length > 1;

    const existing_active = await this.persistence.findActiveCallByRoomId(input.room_id);
    if (existing_active) {
      await this.finalizeCall({
        call_id: existing_active.call_id,
        room_id: input.room_id,
        ended_by: input.caller_id,
        reason: "cancelled",
      });
    }

    const created_record = await this.persistence.createCall({
      room_id: input.room_id,
      title: input.title?.trim() || undefined,
      call_type: input.call_type,
      is_group_call,
      caller_id: input.caller_id,
      invited_user_ids: unique_targets,
      started_at: new Date(),
    });

    this.scheduleRingTimeout(created_record.call_id, input.room_id, on_timeout);
    this.logger.info("meetspace", `Call initiated [${created_record.call_id}] room=${input.room_id} type=${input.call_type}`);

    return toActiveSummary(created_record);
  }

  public async acceptCall(call_id: string, user_id: string): Promise<ActiveCallSummary | null> {
    const existing_record = await this.persistence.findCallById(call_id);
    if (!existing_record || TERMINAL_CALL_STATUSES.has(existing_record.status)) {
      return null;
    }

    this.clearRingTimeout(existing_record.room_id);
    const updated_record = await this.persistence.markCallAnswered({
      call_id,
      user_id,
      answered_at: new Date(),
    });
    if (!updated_record) return null;

    this.logger.info("meetspace", `Call accepted [${call_id}] user=${user_id}`);
    return toActiveSummary(updated_record);
  }

  public async inviteUsers(call_id: string, user_ids: string[]): Promise<MeetspaceCallRecord | null> {
    const existing_record = await this.persistence.findCallById(call_id);
    if (!existing_record || TERMINAL_CALL_STATUSES.has(existing_record.status)) {
      return null;
    }

    const filtered_ids = Array.from(
      new Set(
        user_ids.filter(
          (id) => Boolean(id) && id !== existing_record.caller_id && !existing_record.invited_user_ids.includes(id)
        )
      )
    );
    if (filtered_ids.length === 0) {
      return existing_record;
    }

    return this.persistence.addInvitedUsers(call_id, filtered_ids);
  }

  public async finalizeCall(input: {
    call_id?: string;
    room_id: string;
    ended_by: string | null;
    reason: MeetspaceEndReason;
  }): Promise<FinalizedCallInfo | null> {
    this.clearRingTimeout(input.room_id);

    const existing_record = input.call_id
      ? await this.persistence.findCallById(input.call_id)
      : await this.persistence.findActiveCallByRoomId(input.room_id);

    if (!existing_record) {
      return null;
    }

    if (TERMINAL_CALL_STATUSES.has(existing_record.status)) {
      return {
        record: existing_record,
        notification: this.buildNotification(existing_record, existing_record.end_reason ?? input.reason),
      };
    }

    const ended_at = new Date();
    const duration_seconds = computeDurationSeconds(existing_record.answered_at, ended_at);

    let effective_reason = input.reason;
    if (!existing_record.answered_at && input.reason === "completed") {
      effective_reason = input.ended_by === existing_record.caller_id ? "cancelled" : "rejected";
    }

    const final_status = resolveFinalStatus(Boolean(existing_record.answered_at), effective_reason);
    const finalized_record = await this.persistence.finalizeCall({
      call_id: existing_record.call_id,
      status: final_status,
      ended_at,
      ended_by: input.ended_by,
      end_reason: effective_reason,
      duration_seconds,
    });

    if (!finalized_record) {
      return null;
    }

    const notification = this.buildNotification(finalized_record, effective_reason);
    this.onCallUpdated?.(notification);
    this.logger.info(
      "meetspace",
      `Call finalized [${finalized_record.call_id}] status=${final_status} duration=${duration_seconds}s reason=${effective_reason}`
    );

    return { record: finalized_record, notification };
  }

  public async findActiveCallByRoom(room_id: string): Promise<MeetspaceCallRecord | null> {
    return this.persistence.findActiveCallByRoomId(room_id);
  }

  public async findActiveCallsForUser(user_id: string): Promise<MeetspaceCallRecord[]> {
    return this.persistence.findActiveCallsForUser(user_id);
  }

  public clearRingTimeout(room_id: string): void {
    const existing_timer = this.ring_timers.get(room_id);
    if (!existing_timer) return;
    clearTimeout(existing_timer);
    this.ring_timers.delete(room_id);
  }

  public clearAllTimers(): void {
    for (const timer of this.ring_timers.values()) {
      clearTimeout(timer);
    }
    this.ring_timers.clear();
  }

  private scheduleRingTimeout(call_id: string, room_id: string, on_timeout: OnCallTimeoutCallback): void {
    this.clearRingTimeout(room_id);

    const timer = setTimeout(() => {
      this.ring_timers.delete(room_id);
      void (async () => {
        const finalized = await this.finalizeCall({
          call_id,
          room_id,
          ended_by: null,
          reason: "timeout",
        });
        if (finalized && finalized.record.status === "missed") {
          on_timeout(finalized);
        }
      })();
    }, this.ring_timeout_ms);

    timer.unref();
    this.ring_timers.set(room_id, timer);
  }

  private buildNotification(record: MeetspaceCallRecord, end_reason: MeetspaceEndReason): CallLogNotification {
    return {
      call_id: record.call_id,
      room_id: record.room_id,
      status: record.status,
      duration_seconds: record.duration_seconds,
      ended_at: (record.ended_at ?? new Date()).toISOString(),
      end_reason,
    };
  }
}
