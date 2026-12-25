import { Types, type PipelineStage } from "mongoose";
import { LIMITS } from "../constants/index.js";
import ConnectionModel from "../models/Connection.js";
import type {
  AggregatedConnection,
  ConnectionType,
  IConnectionDocument,
} from "../types/index.js";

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

export const connectionRepository = {
  findByRoomId: (roomId: string): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOne({ room_id: roomId }).exec(),

  findOneToOneBetween: (
    firstUserId: string | Types.ObjectId,
    secondUserId: string | Types.ObjectId
  ): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOne({
      conn_type: "onetoone",
      users: { $all: [firstUserId, secondUserId] },
    }).exec(),

  findRoomIdsForUser: async (userId: Types.ObjectId): Promise<string[]> => {
    const docs = await ConnectionModel.find({ users: userId })
      .select("room_id")
      .lean<Array<{ room_id: string }>>()
      .exec();
    return docs.map((doc) => doc.room_id);
  },

  create: (input: CreateConnectionInput): Promise<IConnectionDocument> =>
    ConnectionModel.create(input),

  updateLastMessage: (
    roomId: string,
    messageId: Types.ObjectId
  ): Promise<IConnectionDocument | null> =>
    ConnectionModel.findOneAndUpdate(
      { room_id: roomId },
      { $set: { lastMessage: messageId } },
      { new: true }
    ).exec(),

  aggregateUserConnectionsSummary: (
    currentUserId: Types.ObjectId,
    options: { cursor?: ParsedChatCursor | null; limit?: number } = {}
  ): Promise<AggregatedConnection[]> => {
    const currentUserIdString = currentUserId.toString();
    const limit = Math.min(
      options.limit && options.limit > 0 ? options.limit : 20,
      LIMITS.MAX_CONNECTIONS_RETURNED
    );

    const pipeline: PipelineStage[] = [
      { $match: { users: currentUserId } },
      {
        $lookup: {
          from: "users",
          localField: "users",
          foreignField: "_id",
          as: "usersData",
        },
      },
      {
        $lookup: {
          from: "messages",
          let: { roomIdStr: "$room_id" },
          pipeline: [
            {
              $match: {
                $expr: { $eq: [{ $toString: "$room_id" }, "$$roomIdStr"] },
                deletedFor: { $ne: currentUserIdString },
              },
            },
            { $sort: { _id: -1 } },
            { $limit: 1 },
            {
              $addFields: {
                isMyMsg: { $eq: ["$sender.id", currentUserIdString] },
                send: true,
              },
            },
          ],
          as: "lastMessageArr",
        },
      },
      {
        $lookup: {
          from: "messages",
          let: { roomIdStr: "$room_id" },
          pipeline: [
            {
              $match: {
                $expr: { $eq: [{ $toString: "$room_id" }, "$$roomIdStr"] },
                deletedFor: { $ne: currentUserIdString },
                seen: false,
                "sender.id": { $ne: currentUserIdString },
              },
            },
            { $count: "count" },
          ],
          as: "unreadArr",
        },
      },
      {
        $addFields: {
          lastMessage: {
            $cond: {
              if: { $gt: [{ $size: "$lastMessageArr" }, 0] },
              then: { $arrayElemAt: ["$lastMessageArr", 0] },
              else: null,
            },
          },
          unreadCount: {
            $ifNull: [{ $arrayElemAt: ["$unreadArr.count", 0] }, 0],
          },
          otherUser: {
            $cond: {
              if: { $eq: ["$conn_type", "onetoone"] },
              then: {
                $arrayElemAt: [
                  {
                    $filter: {
                      input: "$usersData",
                      cond: { $ne: ["$$this._id", currentUserId] },
                    },
                  },
                  0,
                ],
              },
              else: null,
            },
          },
        },
      },
      {
        $addFields: {
          sortField: {
            $cond: {
              if: { $ne: ["$lastMessage", null] },
              then: {
                $convert: {
                  input: "$lastMessage.date",
                  to: "date",
                  onError: "$createdAt",
                  onNull: "$createdAt",
                },
              },
              else: "$createdAt",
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
        $project: {
          room_id: 1,
          conn_type: 1,
          lastMessage: 1,
          createdAt: 1,
          sortField: 1,
          messages: { $literal: [] },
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
          admins: 1,
          online_status: { $ifNull: ["$otherUser.online_status", false] },
          lastSeen: { $ifNull: ["$otherUser.lastSeen", null] },
          unreadCount: 1,
        },
      }
    );

    return ConnectionModel.aggregate<AggregatedConnection>(pipeline).exec();
  },

  aggregateUserConnections: (
    currentUserId: Types.ObjectId,
    _messageLimit: number = LIMITS.DEFAULT_MESSAGES_PER_ROOM
  ): Promise<AggregatedConnection[]> =>
    connectionRepository.aggregateUserConnectionsSummary(currentUserId, {
      limit: LIMITS.MAX_CONNECTIONS_RETURNED,
    }),
};
