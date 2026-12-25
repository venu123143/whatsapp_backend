import express from "express";
import {
  addAdminToGroup,
  addUserToGroup,
  backupMessages,
  createGroup,
  deleteGroup,
  deleteUserFromAdmins,
  getGroupById,
  getGroups,
  leaveUserFromGroup,
  updateGroup,
} from "../controllers/GroupController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { groupMemberSchema } from "../middleware/JoiSchemas.js";
import { uploadPhoto } from "../middleware/uploadMiddleware.js";
import { validateBody } from "../middleware/validate.js";

const router = express.Router();

router.use(authMiddleware);

router.post("/create", uploadPhoto.array("images", 1), createGroup);
router.get("/getall", getGroups);
router.get("/:groupId/backup", backupMessages);
router.get("/:groupId", getGroupById);
router.put("/:groupId", uploadPhoto.array("images", 1), updateGroup);
router.put("/addUserToGroup/:groupId", validateBody(groupMemberSchema), addUserToGroup);
router.put("/addAdminToGroup/:groupId", validateBody(groupMemberSchema), addAdminToGroup);
router.put("/deleteUserFromAdmins/:groupId", validateBody(groupMemberSchema), deleteUserFromAdmins);
router.put("/leaveUserFromGroup/:groupId", leaveUserFromGroup);
router.delete("/:groupId", deleteGroup);

export default router;
