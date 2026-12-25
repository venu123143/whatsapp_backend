import { chatRepository } from "../repositories/chat.repository.js";
import type { ClientMessagePayload, IChatMessageDocument } from "../types/index.js";
import { toObjectId } from "../utils/MongoUtility.js";

export const createMessage = (
  message: ClientMessagePayload
): Promise<IChatMessageDocument> =>
  chatRepository.create({
    room_id: toObjectId(message.room_id),
    message: message.message,
    file: message.file ?? null,
    date: message.date ?? new Date().toISOString(),
    msgType: message.msgType,
    sender: {
      id: message.sender?.id ?? "",
      name: message.sender?.name,
      mobile: message.sender?.mobile ?? "",
      profile: message.sender?.profile,
    },
    conn_type: message.conn_type,
    seen: Boolean(message.seen),
    replyFor: message.replyFor ?? null,
  });

export default { createMessage };
