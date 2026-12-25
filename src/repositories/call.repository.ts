import type { Types } from "mongoose";
import { CALL_USER_PROJECTION } from "../constants/index.js";
import CallsModel from "../models/CallsModel.js";
import type {
  CallEndReason,
  CallStatus,
  CallType,
  ICallDocument,
  PaginationQuery,
} from "../types/index.js";

export interface CreateCallRepoInput {
  socketId: string;
  roomId?: string;
  title?: string;
  callType: CallType;
  status: CallStatus;
  createdBy: Types.ObjectId | string;
  receivers?: Array<Types.ObjectId | string>;
  joinedUsers?: Array<Types.ObjectId | string>;
  isGroupCall?: boolean;
  startedAt?: Date;
  pin?: string;
}

export interface UpdateCallRepoInput {
  status?: CallStatus;
  callDuration?: number;
  answeredAt?: Date | null;
  endedAt?: Date | null;
  endedBy?: Types.ObjectId | string | null;
  endReason?: CallEndReason | null;
  addJoinedUserId?: Types.ObjectId | string;
}

const CALL_POPULATE = [
  { path: "createdBy", select: CALL_USER_PROJECTION },
  { path: "receivers", select: CALL_USER_PROJECTION },
  { path: "joinedUsers", select: CALL_USER_PROJECTION },
];

const ACTIVE_CALL_STATUSES: CallStatus[] = ["ringing", "live"];
const HISTORY_CALL_STATUSES: CallStatus[] = [
  "completed",
  "missed",
  "rejected",
  "cancelled",
  "failed",
];

export const callRepository = {
  create: (input: CreateCallRepoInput): Promise<ICallDocument> =>
    CallsModel.create(input),

  findById: (id: string | Types.ObjectId): Promise<ICallDocument | null> =>
    CallsModel.findById(id).exec(),

  findActiveByRoomId: (roomId: string): Promise<ICallDocument | null> =>
    CallsModel.findOne({
      roomId,
      status: { $in: ACTIVE_CALL_STATUSES },
    })
      .sort({ createdAt: -1 })
      .exec(),

  findActiveForUser: (userId: Types.ObjectId | string): Promise<ICallDocument[]> =>
    CallsModel.find({
      status: { $in: ACTIVE_CALL_STATUSES },
      $or: [
        { createdBy: userId },
        { receivers: userId },
        { joinedUsers: userId },
      ],
    }).exec(),

  findHistoryForUser: async (
    userId: Types.ObjectId | string,
    pagination: PaginationQuery
  ): Promise<{ items: ICallDocument[]; total: number }> => {
    const filter = {
      $or: [
        { createdBy: userId },
        { receivers: userId },
        { joinedUsers: userId },
      ],
      status: { $in: HISTORY_CALL_STATUSES },
    };

    const [items, total] = await Promise.all([
      CallsModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .populate(CALL_POPULATE)
        .exec(),
      CallsModel.countDocuments(filter).exec(),
    ]);

    return { items, total };
  },

  findByStatus: async (
    statuses: CallStatus[],
    pagination: PaginationQuery
  ): Promise<{ items: ICallDocument[]; total: number }> => {
    const filter = { status: { $in: statuses } };

    const [items, total] = await Promise.all([
      CallsModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .populate(CALL_POPULATE)
        .exec(),
      CallsModel.countDocuments(filter).exec(),
    ]);

    return { items, total };
  },

  updateById: (
    id: string | Types.ObjectId,
    input: UpdateCallRepoInput
  ): Promise<ICallDocument | null> => {
    const updateDoc: Record<string, unknown> = {};
    const setFields: Record<string, unknown> = {};

    if (input.status !== undefined) setFields.status = input.status;
    if (input.callDuration !== undefined) setFields.callDuration = Math.max(0, input.callDuration);
    if (input.answeredAt !== undefined) setFields.answeredAt = input.answeredAt;
    if (input.endedAt !== undefined) setFields.endedAt = input.endedAt;
    if (input.endedBy !== undefined) setFields.endedBy = input.endedBy;
    if (input.endReason !== undefined) setFields.endReason = input.endReason;

    if (Object.keys(setFields).length > 0) {
      updateDoc.$set = setFields;
    }
    if (input.addJoinedUserId) {
      updateDoc.$addToSet = { joinedUsers: input.addJoinedUserId };
    }

    return CallsModel.findByIdAndUpdate(id, updateDoc, { new: true })
      .populate(CALL_POPULATE)
      .exec();
  },
};
