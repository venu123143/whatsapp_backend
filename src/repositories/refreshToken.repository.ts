import type { Types } from "mongoose";
import RefreshTokenModel, { type IRefreshToken } from "../models/RefreshTokenModel.js";

export interface CreateRefreshTokenInput {
  user: string;
  tokenHash: string;
  family: string;
  expiresAt: Date;
  userAgent?: string;
  ip?: string;
}

export const refreshTokenRepository = {
  create: (input: CreateRefreshTokenInput): Promise<IRefreshToken> =>
    RefreshTokenModel.create(input),

  findByHash: (tokenHash: string): Promise<IRefreshToken | null> =>
    RefreshTokenModel.findOne({ tokenHash }).exec(),

  /**
   * Atomically marks an unused, unrevoked, unexpired refresh token as used.
   * Guarantees a single refresh token can never be rotated twice concurrently.
   */
  claimForRotation: (tokenHash: string): Promise<IRefreshToken | null> =>
    RefreshTokenModel.findOneAndUpdate(
      {
        tokenHash,
        usedAt: null,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { usedAt: new Date() } },
      { new: true }
    ).exec(),

  setReplacedByHash: (
    id: Types.ObjectId,
    replacedByHash: string
  ): Promise<unknown> =>
    RefreshTokenModel.updateOne(
      { _id: id },
      { $set: { replacedByHash } }
    ).exec(),

  markUsed: (doc: IRefreshToken, replacedByHash: string): Promise<IRefreshToken> => {
    doc.usedAt = new Date();
    doc.replacedByHash = replacedByHash;
    return doc.save();
  },

  revokeFamily: (family: string): Promise<unknown> =>
    RefreshTokenModel.updateMany(
      { family, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    ).exec(),

  revokeByHash: (tokenHash: string): Promise<unknown> =>
    RefreshTokenModel.updateOne(
      { tokenHash, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    ).exec(),

  revokeAllForUser: (userId: string): Promise<unknown> =>
    RefreshTokenModel.updateMany(
      { user: userId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    ).exec(),
};
