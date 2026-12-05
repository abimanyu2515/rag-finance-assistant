import express from "express";
import { register, login } from "../controllers/authController.js";
import { signinIpLimiter, signinEmailLimiter, signupLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

router.post("/signup", signupLimiter, register);
router.post("/signin", signinIpLimiter, signinEmailLimiter, login);

export default router;
