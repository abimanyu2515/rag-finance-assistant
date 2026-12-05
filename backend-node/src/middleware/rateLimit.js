import { rateLimit, ipKeyGenerator } from "express-rate-limit";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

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
