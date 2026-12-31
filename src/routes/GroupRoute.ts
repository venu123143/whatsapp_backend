import express from "express";
import {
  addAdminToGroup,
  addGroupRoomMembers,
  addUserToGroup,
  backupMessages,
  createGroup,
  deleteGroup,
  deleteGroupRoom,
  deleteUserFromAdmins,
  demoteGroupRoomAdmin,
  exportGroupRoom,
  getGroupById,
  getGroups,
  leaveGroupRoom,
  leaveUserFromGroup,
  promoteGroupRoomAdmin,
  removeGroupRoomMember,
  updateGroup,
  updateGroupRoom,
} from "../controllers/GroupController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import {
  addGroupMembersSchema,
  groupAdminSchema,
  groupMemberSchema,
  updateGroupRoomSchema,
} from "../middleware/JoiSchemas.js";
import { uploadPhoto } from "../middleware/uploadMiddleware.js";
import { validateBody } from "../middleware/validate.js";

const router = express.Router();

router.use(authMiddleware);

// Unified group room management APIs (backed by `connections`)
router.patch("/rooms/:roomId", validateBody(updateGroupRoomSchema), updateGroupRoom);
router.post("/rooms/:roomId/members", validateBody(addGroupMembersSchema), addGroupRoomMembers);
router.delete("/rooms/:roomId/members/:userId", removeGroupRoomMember);
router.post("/rooms/:roomId/admins", validateBody(groupAdminSchema), promoteGroupRoomAdmin);
router.delete("/rooms/:roomId/admins/:userId", demoteGroupRoomAdmin);
router.post("/rooms/:roomId/leave", leaveGroupRoom);
router.delete("/rooms/:roomId", deleteGroupRoom);
router.get("/rooms/:roomId/export", exportGroupRoom);

// Legacy group collection APIs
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
