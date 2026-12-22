import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { logGuardrail } from "../services/guardrails/log.js";

const ONE_MINUTE = 60 * 1000;
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;
const ONE_DAY = 24 * ONE_HOUR;

const tooMany = (message) => ({ message });

/**
 * Failed sign-ins per client IP, across all emails. Slows down an attacker
 * spraying one password over many accounts. Successful sign-ins don't count.
 *
 * Sign-in reaches us through the NextAuth server, which forwards the browser's
 * IP in X-Forwarded-For. Express only trusts that header from the addresses in
 * TRUST_PROXY (server.js), so a direct caller can't spoof it.
 */
export const signinIpLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: tooMany("Too many failed sign-in attempts. Try again in 15 minutes."),
});

/**
 * Failed sign-ins per email, from any IP. Stops password guessing and
 * credential stuffing against one account even when the attacker rotates IPs.
 * Trade-off: someone who knows your email can lock you out for 15 minutes.
 */
export const signinEmailLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    return email ? `email:${email}` : `ip:${ipKeyGenerator(req.ip)}`;
  },
  message: tooMany("Too many failed sign-in attempts for this account. Try again in 15 minutes."),
});

/** New accounts per IP. Every sign-up runs bcrypt and writes a row. */
export const signupLimiter = rateLimit({
  windowMs: ONE_HOUR,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: tooMany("Too many sign-up attempts. Try again in an hour."),
});

// ─── AI endpoints ───────────────────────────────────────────────────────
// Each call costs Groq or Sarvam money, so these limit per signed-in user
// (mount them after `protect`). Like the limits above, counts are in memory
// and reset when the server restarts. Limits are read on each request, so
// the env vars below apply after dotenv has run.

const envInt = (name, fallback) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const perUser = ({ name, windowMs, limit, error }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => `user:${req.user.id}`,
    // { error } like the other API errors, so the frontend shows the text.
    handler: (req, res, next, options) => {
      logGuardrail(req.user.id, "rate_limited", { limiter: name, path: req.baseUrl });
      res.status(options.statusCode).json({ error: typeof error === "function" ? error() : error });
    },
  });

/** Chat messages and card approvals (each runs the LLM), per user per minute. Env: AI_LIMIT_PER_MINUTE. */
export const aiMinuteLimiter = perUser({
  name: "ai_minute",
  windowMs: ONE_MINUTE,
  limit: () => envInt("AI_LIMIT_PER_MINUTE", 10),
  error: "You're sending messages too quickly. Wait a minute and try again.",
});

/** The same calls per user per day: a cost ceiling. Env: AI_LIMIT_PER_DAY. */
export const aiDailyLimiter = perUser({
  name: "ai_day",
  windowMs: ONE_DAY,
  limit: () => envInt("AI_LIMIT_PER_DAY", 200),
  error: () => `You've reached today's limit of ${envInt("AI_LIMIT_PER_DAY", 200)} assistant messages. Try again tomorrow.`,
});

/** Speech to text and text to speech, per user per minute. Env: VOICE_LIMIT_PER_MINUTE. */
export const voiceLimiter = perUser({
  name: "voice_minute",
  windowMs: ONE_MINUTE,
  limit: () => envInt("VOICE_LIMIT_PER_MINUTE", 20),
  error: "Too many voice requests. Wait a minute and try again.",
});
