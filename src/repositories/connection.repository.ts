import { Types, type PipelineStage } from "mongoose";
import { LIMITS, MESSAGE_CONSTANTS } from "../constants/index.js";
import ConnectionModel from "../models/Connection.js";
import type { AggregatedConnection, ConnectionType, IChatMessage, IConnectionDocument } from "../types/index.js";

export interface CreateConnectionInput {
  room_id: string;
  conn_type: ConnectionType;
  users: Types.ObjectId[];
  admins: Types.ObjectId[];
  createdBy: Types.ObjectId;
  conn_name?: string;
  about?: string;
  profile?: string;
}

export interface ParsedChatCursor {
  sortTimeMs: number;
  roomId: string;
}

export const parseChatCursor = (raw?: string): ParsedChatCursor | null => {
  if (!raw || typeof raw !== "string") return null;
  const separatorIdx = raw.indexOf("_");
  if (separatorIdx <= 0) return null;
  const ts = Number(raw.slice(0, separatorIdx));
  const roomId = raw.slice(separatorIdx + 1).trim();
  if (!Number.isFinite(ts) || ts <= 0 || !roomId) return null;
  return { sortTimeMs: ts, roomId };
};

export const formatChatCursor = (conn: Pick<AggregatedConnection, "room_id" | "sortField" | "createdAt">): string => {
  const rawDate = conn.sortField ?? conn.createdAt ?? new Date(0);
  const ms = rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
  const safeMs = Number.isFinite(ms) ? ms : 0;
  return `${safeMs}_${conn.room_id}`;
};

const truncateMessageExpr = (fieldPath: string) => ({
  $let: {
    vars: { raw: { $ifNull: [fieldPath, ""] } },
    in: {
      $cond: {
        if: { $gt: [{ $strLenCP: "$$raw" }, MESSAGE_CONSTANTS.LAST_MESSAGE_PREVIEW_MAX_LENGTH] },
        then: { $concat: [{ $substrCP: ["$$raw", 0, MESSAGE_CONSTANTS.LAST_MESSAGE_PREVIEW_MAX_LENGTH] }, "..."] },
        else: "$$raw",
      },
    },
  },
});

export const connectionRepository = {
  findByRoomId: (roomId: string): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOne({ room_id: roomId }).exec(),

  findOneToOneBetween: (firstUserId: string | Types.ObjectId, secondUserId: string | Types.ObjectId): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOne({ conn_type: "onetoone", users: { $all: [firstUserId, secondUserId] } }).exec(),

  findRoomIdsForUser: async (userId: Types.ObjectId): Promise<string[]> => {
    const docs = await ConnectionModel.find({ users: userId })
      .select("room_id")
      .lean<Array<{ room_id: string }>>()
      .exec();
    return docs.map((doc) => doc.room_id);
  },

  create: (input: CreateConnectionInput): Promise<IConnectionDocument> =>
    ConnectionModel.create(input),

  updateLastMessage: (roomId: string, messageId: Types.ObjectId): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOneAndUpdate({ room_id: roomId }, { $set: { lastMessage: messageId } }, { returnDocument: "after" }).exec(),

  updateGroupByRoomId: (roomId: string, patch: { conn_name?: string; about?: string; profile?: string }): Promise<IConnectionDocument | null> => {
    const update: Record<string, string> = {};
    if (patch.conn_name !== undefined) update.conn_name = patch.conn_name;
    if (patch.about !== undefined) update.about = patch.about;
    if (patch.profile !== undefined) update.profile = patch.profile;
    return ConnectionModel.findOneAndUpdate({ room_id: roomId, conn_type: "group" }, { $set: update }, { returnDocument: "after" }).exec();
  },

  addMembersToGroup: (roomId: string, userIds: Types.ObjectId[]): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOneAndUpdate({ room_id: roomId, conn_type: "group" }, { $addToSet: { users: { $each: userIds } } }, { returnDocument: "after" }).exec(),

  removeMemberFromGroup: (roomId: string, userId: Types.ObjectId, promoteAdminId?: Types.ObjectId): Promise<IConnectionDocument | null> => {
    const update: Record<string, unknown> = { $pull: { users: userId, admins: userId } };
    if (promoteAdminId) {
      update.$addToSet = { admins: promoteAdminId };
    }
    return ConnectionModel.findOneAndUpdate({ room_id: roomId, conn_type: "group" }, update, { returnDocument: "after" }).exec();
  },

  addAdminToGroup: (roomId: string, userId: Types.ObjectId): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOneAndUpdate({ room_id: roomId, conn_type: "group" }, { $addToSet: { admins: userId } }, { returnDocument: "after" }).exec(),

  removeAdminFromGroup: (roomId: string, userId: Types.ObjectId): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOneAndUpdate({ room_id: roomId, conn_type: "group" }, { $pull: { admins: userId } }, { returnDocument: "after" }).exec(),

  deleteGroupByRoomId: (roomId: string): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOneAndDelete({ room_id: roomId, conn_type: "group" }).exec(),

  getAggregatedGroupByRoomId: async (roomId: string, currentUserId: Types.ObjectId): Promise<AggregatedConnection | null> => {
    const [row] = await ConnectionModel.aggregate<AggregatedConnection>([
      { $match: { room_id: roomId, conn_type: "group" } },
      {
        $lookup: {
          from: "users",
          localField: "users",
          foreignField: "_id",
          pipeline: [{ $project: { _id: 1, name: 1, mobile: 1, profile: 1, about: 1, lastSeen: 1 } }],
          as: "usersData",
        },
      },
      {
        $project: {
          _id: 1,
          room_id: 1,
          conn_type: 1,
          createdAt: 1,
          sortField: "$updatedAt",
          messages: { $literal: [] },
          unreadCount: { $literal: 0 },
          display_name: "$conn_name",
          profile: 1,
          about: { $ifNull: ["$about", null] },
          admins: 1,
          online_status: { $literal: false },
          lastSeen: { $literal: null },
          users: {
            $map: {
              input: "$usersData",
              as: "u",
              in: {
                _id: "$$u._id",
                name: "$$u.name",
                phoneNumber: "$$u.mobile",
                profile: "$$u.profile",
                about: "$$u.about",
                lastSeen: "$$u.lastSeen",
                display_name: { $ifNull: ["$$u.name", "$$u.mobile"] },
              },
            },
          },
        },
      },
    ]).exec();
    return row ?? null;
  },

  /**
   * Single-pipeline summary query for sidebar chat list:
   * 1. Filters by user using `{ users: 1, updatedAt: -1 }` index.
   * 2. Fetches ONLY `{ _id, message, date }` of `lastMessage` via O(1) `_id` lookup.
   * 3. Sorts, applies cursor, and slices to `limit + 1` BEFORE `users` and `unreadCount` lookups.
   * 4. Uses indexed `room_id` (ObjectId) match for `unreadCount` and legacy fallback `lastMessage`.
   */
  aggregateUserConnectionsSummary: (currentUserId: Types.ObjectId, options: { cursor?: ParsedChatCursor | null; limit?: number } = {}): Promise<AggregatedConnection[]> => {
    const currentUserIdString = currentUserId.toString();
    const limit = Math.min(options.limit && options.limit > 0 ? options.limit : 20, LIMITS.MAX_CONNECTIONS_RETURNED);

    const pipeline: PipelineStage[] = [
      { $match: { users: currentUserId } },
      {
        $project: {
          room_id: 1,
          conn_type: 1,
          conn_name: 1,
          profile: 1,
          about: 1,
          users: 1,
          admins: 1,
          lastMessage: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
      {
        $lookup: {
          from: "messages",
          localField: "lastMessage",
          foreignField: "_id",
          pipeline: [{ $project: { _id: 1, message: 1, date: 1, deletedFor: 1 } }],
          as: "lastMsgDocArr",
        },
      },
      {
        $addFields: {
          hasLastMsgDoc: { $gt: [{ $size: "$lastMsgDocArr" }, 0] },
          lastMsgRaw: { $arrayElemAt: ["$lastMsgDocArr", 0] },
        },
      },
      {
        $addFields: {
          sortField: {
            $cond: {
              if: "$hasLastMsgDoc",
              then: {
                $convert: {
                  input: "$lastMsgRaw.date",
                  to: "date",
                  onError: { $ifNull: ["$updatedAt", "$createdAt"] },
                  onNull: { $ifNull: ["$updatedAt", "$createdAt"] },
                },
              },
              else: { $ifNull: ["$updatedAt", "$createdAt"] },
            },
          },
        },
      },
    ];

    if (options.cursor) {
      const cursorDate = new Date(options.cursor.sortTimeMs);
      pipeline.push({
        $match: {
          $or: [
            { sortField: { $lt: cursorDate } },
            { sortField: cursorDate, room_id: { $lt: options.cursor.roomId } },
          ],
        },
      });
    }

    pipeline.push(
      { $sort: { sortField: -1, room_id: -1 } },
      { $limit: limit + 1 },
      {
        $addFields: {
          roomObjectId: {
            $convert: { input: "$room_id", to: "objectId", onError: null, onNull: null },
          },
          lastMessageVisible: {
            $cond: {
              if: {
                $and: [
                  "$hasLastMsgDoc",
                  { $not: { $in: [currentUserIdString, { $ifNull: ["$lastMsgRaw.deletedFor", []] }] } },
                ],
              },
              then: {
                _id: "$lastMsgRaw._id",
                message: truncateMessageExpr("$lastMsgRaw.message"),
                date: "$lastMsgRaw.date",
              },
              else: null,
            },
          },
        },
      },
      {
        $lookup: {
          from: "messages",
          let: { roomOid: "$roomObjectId", hasLast: { $ne: ["$lastMessageVisible", null] } },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$$hasLast", false] },
                    { $ne: ["$$roomOid", null] },
                    { $eq: ["$room_id", "$$roomOid"] },
                  ],
                },
                deletedFor: { $ne: currentUserIdString },
              },
            },
            { $sort: { _id: -1 } },
            { $limit: 1 },
            { $project: { _id: 1, message: truncateMessageExpr("$message"), date: 1 } },
          ],
          as: "fallbackLastMsgArr",
        },
      },
      {
        $lookup: {
          from: "messages",
          let: { roomOid: "$roomObjectId" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $ne: ["$$roomOid", null] },
                    { $eq: ["$room_id", "$$roomOid"] },
                  ],
                },
                seen: false,
                "sender.id": { $ne: currentUserIdString },
                deletedFor: { $ne: currentUserIdString },
              },
            },
            { $count: "count" },
          ],
          as: "unreadArr",
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "users",
          foreignField: "_id",
          pipeline: [
            {
              $project: {
                _id: 1,
                name: 1,
                mobile: 1,
                profile: 1,
                about: 1,
                online_status: 1,
                lastSeen: 1,
              },
            },
          ],
          as: "usersData",
        },
      },
      {
        $addFields: {
          otherUser: {
            $cond: {
              if: { $eq: ["$conn_type", "onetoone"] },
              then: {
                $arrayElemAt: [
                  { $filter: { input: "$usersData", cond: { $ne: ["$$this._id", currentUserId] } } },
                  0,
                ],
              },
              else: null,
            },
          },
        },
      },
      {
        $project: {
          _id: 1,
          room_id: 1,
          conn_type: 1,
          createdAt: 1,
          sortField: 1,
          messages: { $literal: [] },
          lastMessage: { $ifNull: ["$lastMessageVisible", { $ifNull: [{ $arrayElemAt: ["$fallbackLastMsgArr", 0] }, null] }] },
          unreadCount: { $ifNull: [{ $arrayElemAt: ["$unreadArr.count", 0] }, 0] },
          display_name: {
            $cond: {
              if: { $eq: ["$conn_type", "onetoone"] },
              then: { $ifNull: ["$otherUser.name", "$otherUser.mobile"] },
              else: "$conn_name",
            },
          },
          profile: {
            $cond: {
              if: { $eq: ["$conn_type", "onetoone"] },
              then: "$otherUser.profile",
              else: "$profile",
            },
          },
          about: {
            $cond: {
              if: { $eq: ["$conn_type", "onetoone"] },
              then: { $ifNull: ["$otherUser.about", null] },
              else: { $ifNull: ["$about", null] },
            },
          },
          admins: 1,
          online_status: { $ifNull: ["$otherUser.online_status", false] },
          lastSeen: { $ifNull: ["$otherUser.lastSeen", null] },
          users: {
            $map: {
              input: "$usersData",
              as: "u",
              in: {
                _id: "$$u._id",
                name: "$$u.name",
                phoneNumber: "$$u.mobile",
                profile: "$$u.profile",
                about: "$$u.about",
                lastSeen: "$$u.lastSeen",
                display_name: { $ifNull: ["$$u.name", "$$u.mobile"] },
              },
            },
          },
        },
      }
    );

    return ConnectionModel.aggregate<AggregatedConnection>(pipeline).exec();
  },

  /**
   * Single-round-trip room check + cursor-paginated messages query.
   * Uses the unique `connections.room_id` index to verify membership and fetches
   * lean message objects (no Mongoose hydration, no `deletedFor` payload) using
   * the `{ room_id: 1, _id: -1 }` compound index on `messages`.
   */
  getRoomMessagesWithMembership: async (
    roomId: string,
    roomObjectId: Types.ObjectId,
    currentUserObjectId: Types.ObjectId,
    currentUserId: string,
    limit: number,
    options: { cursorId?: Types.ObjectId; beforeIso?: string } = {}
  ): Promise<{ exists: boolean; isMember: boolean; messages: Array<Omit<IChatMessage, "deletedFor">> }> => {
    const useIdSort = Boolean(options.cursorId || !options.beforeIso);
    const matchClause: Record<string, unknown> = {
      $expr: { $eq: ["$$isMember", true] },
      room_id: roomObjectId,
      deletedFor: { $ne: currentUserId },
    };
    if (options.cursorId) {
      matchClause._id = { $lt: options.cursorId };
    } else if (options.beforeIso) {
      matchClause.date = { $lt: options.beforeIso };
    }

    const [row] = await ConnectionModel.aggregate<{
      isMember: boolean;
      messages: Array<Omit<IChatMessage, "deletedFor">>;
    }>([
      { $match: { room_id: roomId } },
      { $project: { _id: 0, isMember: { $in: [currentUserObjectId, "$users"] } } },
      {
        $lookup: {
          from: "messages",
          let: { isMember: "$isMember" },
          pipeline: [
            { $match: matchClause },
            { $sort: useIdSort ? { _id: -1 } : { date: -1, _id: -1 } },
            { $limit: limit + 1 },
            { $project: { deletedFor: 0 } },
          ],
          as: "messages",
        },
      },
    ]).exec();

    if (!row) {
      return { exists: false, isMember: false, messages: [] };
    }
    return { exists: true, isMember: Boolean(row.isMember), messages: row.messages ?? [] };
  },

  aggregateUserConnections: (currentUserId: Types.ObjectId, _messageLimit: number = LIMITS.DEFAULT_MESSAGES_PER_ROOM): Promise<AggregatedConnection[]> =>
    connectionRepository.aggregateUserConnectionsSummary(currentUserId, { limit: LIMITS.MAX_CONNECTIONS_RETURNED }),
};
