import express from "express";
import {
  UpdateUser,
  deleteFromS3,
  getAllUsers,
  getCurrentUser,
  logoutAllDevices,
  logoutUser,
  refreshAccessToken,
  SendOtpViaSms,
  updateProfile,
  uploadImagesToS3,
  verifyOtp,
} from "../controllers/UserController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { sendOtpSchema, updateUserSchema, verifyOtpSchema } from "../middleware/JoiSchemas.js";
import { chatUpload, uploadPhoto } from "../middleware/uploadMiddleware.js";
import { validateBody } from "../middleware/validate.js";
import { sessionMiddleware } from "../services/session.service.js";

const router = express.Router();

router.post("/sendotp", sessionMiddleware, validateBody(sendOtpSchema), SendOtpViaSms);
router.post("/verifyotp", validateBody(verifyOtpSchema), verifyOtp);
router.post("/refresh", refreshAccessToken);
router.post("/logout", logoutUser);
router.get("/logout", logoutUser);

router.get("/me", authMiddleware, getCurrentUser);
router.post("/logout-all", authMiddleware, logoutAllDevices);
router.put("/updateuser/:id", authMiddleware, validateBody(updateUserSchema), UpdateUser);
router.put("/updateprofile/:id", authMiddleware, uploadPhoto.array("images", 1), updateProfile);
router.get("/", authMiddleware, getAllUsers);
router.post("/images", authMiddleware, chatUpload.array("image", 5), uploadImagesToS3);
router.delete("/img/:key", authMiddleware, deleteFromS3);

export default router;
