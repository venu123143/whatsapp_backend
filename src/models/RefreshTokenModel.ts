import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface IRefreshToken extends Document<Types.ObjectId> {
  user: Types.ObjectId;
  tokenHash: string;
  family: string;
  expiresAt: Date;
  usedAt?: Date | null;
  revokedAt?: Date | null;
  replacedByHash?: string | null;
  userAgent?: string;
  ip?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const refreshTokenSchema = new Schema<IRefreshToken>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    family: {
      type: String,
      required: true,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    replacedByHash: {
      type: String,
      default: null,
    },
    userAgent: {
      type: String,
    },
    ip: {
      type: String,
    },
  },
  { collection: "refresh_tokens", timestamps: true, versionKey: false }
);

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model<IRefreshToken>("RefreshToken", refreshTokenSchema);
