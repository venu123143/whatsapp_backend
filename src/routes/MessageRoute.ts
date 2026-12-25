import express from "express";
import {
  createMessage,
  getChatMessages,
  getChatsList,
  updateMessage,
} from "../controllers/MessageController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import {
  legacyMessageCreateSchema,
  legacyMessageUpdateSchema,
} from "../middleware/JoiSchemas.js";
import { validateBody } from "../middleware/validate.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/chats", getChatsList);
router.get("/chats/:roomId/messages", getChatMessages);

router.post("/create", validateBody(legacyMessageCreateSchema), createMessage);
router.put("/update", validateBody(legacyMessageUpdateSchema), updateMessage);

export default router;
