import { Types } from "mongoose";
import UserModel from "../models/UserModel.js";
import type { IUser, IUserDocument, UpdateUserDto } from "../types/index.js";

export const userRepository = {
  findById: (id: string | Types.ObjectId): Promise<IUserDocument | null> =>
    UserModel.findById(id).exec(),

  findLeanById: (id: string | Types.ObjectId): Promise<IUser | null> =>
    UserModel.findById(id).select("-chat").lean<IUser>().exec(),

  findByMobile: (mobile: string): Promise<IUserDocument | null> =>
    UserModel.findOne({ mobile }).exec(),

  create: (data: { mobile: string; socket_id: string; name?: string }): Promise<IUserDocument> =>
    UserModel.create(data),

  findAllExcept: (excludeUserId: string | Types.ObjectId): Promise<IUserDocument[]> =>
    UserModel.find({ _id: { $ne: excludeUserId } })
      .sort({ name: 1, mobile: 1 })
      .exec(),

  updateById: (id: string | Types.ObjectId, patch: UpdateUserDto): Promise<IUserDocument | null> => {
    const update: Partial<UpdateUserDto> = {};
    if (patch.name !== undefined) update.name = patch.name;
    if (patch.about !== undefined) update.about = patch.about;
    if (patch.profile !== undefined) update.profile = patch.profile;

    return UserModel.findByIdAndUpdate(id, { $set: update }, { returnDocument: "after" }).exec();
  },

  updatePresence: (id: string | Types.ObjectId, isOnline: boolean, lastSeen: Date | null): Promise<IUserDocument | null> =>
    UserModel.findByIdAndUpdate(id, { $set: { online_status: isOnline, lastSeen } }, { returnDocument: "after" }).exec(),
};
