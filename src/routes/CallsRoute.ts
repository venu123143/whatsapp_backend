import express from "express";
import {
  createCall,
  getCalls,
  getLiveCalls,
  updateCall,
} from "../controllers/CallsController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { createCallSchema, updateCallSchema } from "../middleware/JoiSchemas.js";
import { validateBody } from "../middleware/validate.js";

const router = express.Router();

router.use(authMiddleware);

router.post("/create-call", validateBody(createCallSchema), createCall);
router.get("/get-calls-history", getCalls);
router.get("/get-live-calls", getLiveCalls);
router.put("/update-call/:id", validateBody(updateCallSchema), updateCall);

export default router;
