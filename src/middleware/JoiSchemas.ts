import Joi from "joi";

const objectIdPattern = /^[0-9a-fA-F]{24}$/;

export const sendOtpSchema = Joi.object({
  mobile: Joi.string()
    .trim()
    .pattern(/^[6-9]\d{9}$/)
    .required()
    .messages({
      "string.pattern.base": "Enter a valid 10-digit Indian mobile number.",
      "any.required": "Mobile number is required.",
    }),
});

export const verifyOtpSchema = Joi.object({
  otp: Joi.array()
    .items(Joi.alternatives().try(Joi.number().integer().min(0).max(9), Joi.string().pattern(/^\d$/)))
    .length(6)
    .required()
    .messages({
      "array.length": "OTP must contain exactly 6 digits.",
      "any.required": "OTP is required.",
    }),
});

export const updateUserSchema = Joi.object({
  name: Joi.string().trim().min(1).max(60),
  about: Joi.string().trim().allow("").max(200),
  profile: Joi.string().allow("").max(2048),
}).min(1);

export const createCallSchema = Joi.object({
  title: Joi.string().trim().allow("").max(100),
  callType: Joi.string()
    .valid("audio_call", "video_call", "audio", "video")
    .default("video_call"),
  pin: Joi.string()
    .pattern(/^[0-9]{4}$/)
    .allow("", null)
    .messages({
      "string.pattern.base": "PIN must be a 4-digit number.",
    }),
  roomId: Joi.string().trim(),
  isGroupCall: Joi.boolean(),
  receivers: Joi.array().items(Joi.string().pattern(objectIdPattern)),
});

export const updateCallSchema = Joi.object({
  status: Joi.string().valid("ringing", "live", "completed", "missed", "rejected", "cancelled", "failed"),
  userId: Joi.string().pattern(objectIdPattern),
  callDuration: Joi.number().min(0),
  endReason: Joi.string().valid("completed", "rejected", "cancelled", "missed", "timeout", "disconnect", "error"),
}).min(1);

export const groupMemberSchema = Joi.object({
  _id: Joi.string().pattern(objectIdPattern).required(),
});

export const updateGroupRoomSchema = Joi.object({
  conn_name: Joi.string().trim().min(1).max(60),
  about: Joi.string().trim().allow("").max(200),
  profile: Joi.string().trim().allow("").max(2048),
}).min(1);

export const addGroupMembersSchema = Joi.object({
  userIds: Joi.array().items(Joi.string().pattern(objectIdPattern)).min(1).max(50).required(),
});

export const groupAdminSchema = Joi.object({
  userId: Joi.string().pattern(objectIdPattern).required(),
});

export const legacyMessageCreateSchema = Joi.object({
  message: Joi.string().required(),
  msgType: Joi.string().valid("text", "image", "video", "notification"),
  senderId: Joi.string(),
  receiverId: Joi.string(),
  conn_type: Joi.string().valid("group", "onetoone"),
  image: Joi.string().allow(""),
  seen: Joi.boolean(),
  right: Joi.boolean(),
  date: Joi.date(),
});

export const legacyMessageUpdateSchema = Joi.object({
  id: Joi.string().pattern(objectIdPattern).required(),
  message: Joi.string(),
  seen: Joi.boolean(),
}).min(2);

export { sendOtpSchema as signUpSchema, verifyOtpSchema as loginSchema };
