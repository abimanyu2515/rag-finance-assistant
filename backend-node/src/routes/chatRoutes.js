import express from "express";
import { chatWithAI } from "../controllers/chatController.js";
import { protect } from "../middleware/authMiddleware.js";
import { aiMinuteLimiter, aiDailyLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

router.post("/", protect, aiMinuteLimiter, aiDailyLimiter, chatWithAI);

export default router;
