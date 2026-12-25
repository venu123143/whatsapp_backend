import type { Types } from "mongoose";
import GroupModel from "../models/GroupModel.js";
import UserModel from "../models/UserModel.js";
import type { IGroupDocument, UpdateGroupDto } from "../types/index.js";

export interface CreateGroupRepoInput {
  name: string;
  socket_id: string;
  users: Array<string | Types.ObjectId>;
  admins: Array<string | Types.ObjectId>;
  createdBy: string | Types.ObjectId;
  profile?: string;
  description?: string;
  status?: string;
}

const GROUP_POPULATE = [
  { path: "users", model: UserModel, select: "socket_id name mobile profile about online_status lastSeen" },
  { path: "createdBy", model: UserModel, select: "socket_id name mobile profile about" },
  { path: "admins", model: UserModel, select: "socket_id name mobile profile about" },
];

export const groupRepository = {
  create: (input: CreateGroupRepoInput): Promise<IGroupDocument> =>
    GroupModel.create(input),

  findById: (groupId: string): Promise<IGroupDocument | null> =>
    GroupModel.findById(groupId).exec(),

  findByIdPopulated: (groupId: string | Types.ObjectId): Promise<IGroupDocument | null> =>
    GroupModel.findById(groupId).populate(GROUP_POPULATE).exec(),

  findAllForUser: (userId: string | Types.ObjectId): Promise<IGroupDocument[]> =>
    GroupModel.find({
      $or: [{ users: userId }, { admins: userId }, { createdBy: userId }],
    })
      .populate(GROUP_POPULATE)
      .sort({ updatedAt: -1 })
      .exec(),

  updateById: (groupId: string, patch: UpdateGroupDto): Promise<IGroupDocument | null> => {
    const update: Partial<UpdateGroupDto> = {};
    if (patch.name !== undefined) update.name = patch.name;
    if (patch.status !== undefined) update.status = patch.status;
    if (patch.description !== undefined) update.description = patch.description;
    if (patch.profile !== undefined) update.profile = patch.profile;

    return GroupModel.findByIdAndUpdate(groupId, { $set: update }, { new: true })
      .populate(GROUP_POPULATE)
      .exec();
  },

  deleteById: (groupId: string): Promise<IGroupDocument | null> =>
    GroupModel.findByIdAndDelete(groupId).exec(),

  addMember: (groupId: string, userId: string): Promise<IGroupDocument | null> =>
    GroupModel.findByIdAndUpdate(
      groupId,
      { $addToSet: { users: userId } },
      { new: true }
    )
      .populate(GROUP_POPULATE)
      .exec(),

  addAdmin: (groupId: string, adminId: string): Promise<IGroupDocument | null> =>
    GroupModel.findByIdAndUpdate(
      groupId,
      { $addToSet: { admins: adminId, users: adminId } },
      { new: true }
    )
      .populate(GROUP_POPULATE)
      .exec(),

  removeAdmin: (groupId: string, userId: string): Promise<IGroupDocument | null> =>
    GroupModel.findByIdAndUpdate(
      groupId,
      { $pull: { admins: userId } },
      { new: true }
    )
      .populate(GROUP_POPULATE)
      .exec(),

  removeMember: (groupId: string, userId: string): Promise<IGroupDocument | null> =>
    GroupModel.findByIdAndUpdate(
      groupId,
      { $pull: { users: userId, admins: userId } },
      { new: true }
    )
      .populate(GROUP_POPULATE)
      .exec(),
};
