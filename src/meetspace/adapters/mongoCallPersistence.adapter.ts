import { Types } from "mongoose";
import { MeetspaceCallModel, type IMeetspaceCallDocument } from "../models/meetspaceCall.model.js";
import type {
  CreateCallRecordInput,
  FinalizeCallRecordInput,
  MarkCallAnsweredInput,
  MeetspaceCallRecord,
} from "../types/index.js";
import type { ICallPersistenceAdapter } from "./callPersistence.adapter.js";

const ACTIVE_STATUSES = ["ringing", "live"] as const;

const toCallRecord = (doc: IMeetspaceCallDocument): MeetspaceCallRecord => ({
  call_id: doc._id.toString(),
  room_id: doc.room_id,
  title: doc.title,
  call_type: doc.call_type,
  is_group_call: doc.is_group_call,
  status: doc.status,
  caller_id: doc.caller_id,
  invited_user_ids: doc.invited_user_ids,
  joined_user_ids: doc.joined_user_ids,
  started_at: doc.started_at,
  answered_at: doc.answered_at,
  ended_at: doc.ended_at,
  ended_by: doc.ended_by,
  end_reason: doc.end_reason,
  duration_seconds: doc.duration_seconds,
});

const isValidObjectId = (value: string): boolean => Types.ObjectId.isValid(value);

export class MongoCallPersistenceAdapter implements ICallPersistenceAdapter {
  public async createCall(input: CreateCallRecordInput): Promise<MeetspaceCallRecord> {
    const created_doc = await MeetspaceCallModel.create({
      room_id: input.room_id,
      title: input.title,
      call_type: input.call_type,
      is_group_call: input.is_group_call,
      status: "ringing",
      caller_id: input.caller_id,
      invited_user_ids: input.invited_user_ids,
      joined_user_ids: [input.caller_id],
      started_at: input.started_at,
    });
    return toCallRecord(created_doc);
  }

  public async findCallById(call_id: string): Promise<MeetspaceCallRecord | null> {
    if (!isValidObjectId(call_id)) return null;
    const found_doc = await MeetspaceCallModel.findById(call_id).exec();
    return found_doc ? toCallRecord(found_doc) : null;
  }

  public async findActiveCallByRoomId(room_id: string): Promise<MeetspaceCallRecord | null> {
    const found_doc = await MeetspaceCallModel.findOne({
      room_id,
      status: { $in: ACTIVE_STATUSES },
    })
      .sort({ started_at: -1 })
      .exec();
    return found_doc ? toCallRecord(found_doc) : null;
  }

  public async findActiveCallsForUser(user_id: string): Promise<MeetspaceCallRecord[]> {
    const found_docs = await MeetspaceCallModel.find({
      status: { $in: ACTIVE_STATUSES },
      $or: [
        { caller_id: user_id },
        { invited_user_ids: user_id },
        { joined_user_ids: user_id },
      ],
    }).exec();
    return found_docs.map((doc) => toCallRecord(doc));
  }

  public async addInvitedUsers(call_id: string, user_ids: string[]): Promise<MeetspaceCallRecord | null> {
    if (!isValidObjectId(call_id)) return null;
    const updated_doc = await MeetspaceCallModel.findByIdAndUpdate(
      call_id,
      {
        $addToSet: { invited_user_ids: { $each: user_ids } },
        $set: { is_group_call: true },
      },
      { returnDocument: "after" }
    ).exec();
    return updated_doc ? toCallRecord(updated_doc) : null;
  }

  public async markCallAnswered(input: MarkCallAnsweredInput): Promise<MeetspaceCallRecord | null> {
    if (!isValidObjectId(input.call_id)) return null;
    const existing_doc = await MeetspaceCallModel.findById(input.call_id).exec();
    if (!existing_doc) return null;

    const updated_doc = await MeetspaceCallModel.findByIdAndUpdate(
      input.call_id,
      {
        $set: {
          status: "live",
          answered_at: existing_doc.answered_at ?? input.answered_at,
        },
        $addToSet: { joined_user_ids: input.user_id },
      },
      { returnDocument: "after" }
    ).exec();
    return updated_doc ? toCallRecord(updated_doc) : null;
  }

  public async finalizeCall(input: FinalizeCallRecordInput): Promise<MeetspaceCallRecord | null> {
    if (!isValidObjectId(input.call_id)) return null;
    const updated_doc = await MeetspaceCallModel.findByIdAndUpdate(
      input.call_id,
      {
        $set: {
          status: input.status,
          ended_at: input.ended_at,
          ended_by: input.ended_by,
          end_reason: input.end_reason,
          duration_seconds: input.duration_seconds,
        },
      },
      { returnDocument: "after" }
    ).exec();
    return updated_doc ? toCallRecord(updated_doc) : null;
  }
}
