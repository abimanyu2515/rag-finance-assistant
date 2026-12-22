import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { aiMinuteLimiter, aiDailyLimiter } from "../middleware/rateLimit.js";
import { approveAction, rejectAction } from "../controllers/actionController.js";

// Approval cards the assistant proposed (services/actions/)
const router = express.Router();

// Approving writes a follow up with the LLM, so it shares the chat's limits.
router.post("/:id/approve", protect, aiMinuteLimiter, aiDailyLimiter, approveAction);
router.post("/:id/reject", protect, rejectAction);

export default router;
