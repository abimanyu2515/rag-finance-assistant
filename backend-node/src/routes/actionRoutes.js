import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { approveAction, rejectAction } from "../controllers/actionController.js";

// Approval cards the assistant proposed (services/actions/)
const router = express.Router();

router.post("/:id/approve", protect, approveAction);
router.post("/:id/reject", protect, rejectAction);

export default router;
