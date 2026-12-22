/**
 * Cleans text before it reaches the model, so data can't pose as instructions.
 *
 * Transaction fields come from bank feeds and imports, which the user doesn't
 * control. They are cleaned twice: when imported (services/importTransactions.js)
 * and again at the model boundary (cleanForModel), which also covers rows stored
 * before this existed.
 */

// Control characters (except tab and newline), zero-width space, direction marks,
// bidi embeddings and isolates, invisible operators, BOM, and Unicode tag characters
// (U+E0000..E007F, used to hide text from people but not from models).
// ZWNJ and ZWJ (U+200C, U+200D) are kept: Indian scripts and emoji need them.
const INVISIBLE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu;

export const stripInvisible = (text) => text.replace(INVISIBLE, "");

/** Longest stored value per transaction text field. */
export const FIELD_LIMITS = { merchant: 80, name: 120, category: 40 };

/** One line of plain text: invisible characters removed, whitespace collapsed, capped. null when empty. */
export const cleanText = (value, max) => {
  if (value == null) return null;
  const text = stripInvisible(String(value)).replace(/\s+/g, " ").trim().slice(0, max);
  return text || null;
};

// ─── Sensitive identifiers ──────────────────────────────────────────────
// Bank-feed text can hold account and card numbers, phone numbers, Aadhaar,
// PAN, UPI ids and emails (e.g. "UPI/ravi.k@okaxis/98xxxxxx12"). The model
// never needs them, so they are masked before any text goes to Groq. The
// user still sees them in their own transaction list; only the LLM doesn't.

const EMAIL_OR_UPI = /\b[A-Za-z0-9._%+-]+@([A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)*)\b/g;
const PAN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
// 9 or more digits, optionally split by single spaces or dashes: account, card, phone, Aadhaar.
// Not part of a longer number: no word character or ₹ before it, no "1," or "1." before or ",1" / ".1" after.
// A sentence's full stop or comma right after it is fine ("My account is 001234567890.").
const LONG_NUMBER = /(?<![\w₹])(?<!\d[.,])(?:\+\d{1,3}[ -]?)?\d(?:[ -]?\d){8,}(?!\w)(?![.,]\d)/g;
const ISO_DATE = /\d{4}-\d{2}-\d{2}/;
const AMOUNT_BEFORE = /(?:₹|\bRs\.?|\bINR)\s*$/i;

/**
 * Masks account, card and phone numbers (last 4 digits kept), PAN, emails and
 * UPI ids. Amounts written with ₹ / Rs / INR and dates are left alone.
 * @param {string} text
 * @param {string[]} [hits] - gets one entry per mask ("number", "pan", "email"), for logging
 */
export const maskSensitive = (text, hits) => {
  if (!text) return text;
  return text
    .replace(EMAIL_OR_UPI, (m, domain) => (hits?.push("email"), `***@${domain}`))
    .replace(PAN, () => (hits?.push("pan"), "[PAN]"))
    .replace(LONG_NUMBER, (m, offset, whole) => {
      if (ISO_DATE.test(m) || AMOUNT_BEFORE.test(whole.slice(Math.max(0, offset - 6), offset))) return m;
      hits?.push("number");
      return `••••${m.replace(/\D/g, "").slice(-4)}`;
    });
};

/** cleanText, then maskSensitive: for any untrusted text placed in a prompt. */
export const cleanForPrompt = (value, max, hits) => maskSensitive(cleanText(value, max), hits);

/**
 * Every string in a tool result, cleaned, capped and masked. Numbers, booleans
 * and nulls are kept as they are, and so are id fields, which the model passes
 * back to tools (propose_fraud_review needs the transaction id).
 * @param {string[]} [hits] - see maskSensitive
 */
export const cleanForModel = (value, max = 300, hits, key = "") => {
  if (typeof value === "string") {
    const clean = cleanText(value, max) ?? "";
    return /(^|_)id$/i.test(key) ? clean : maskSensitive(clean, hits);
  }
  if (Array.isArray(value)) return value.map((v) => cleanForModel(v, max, hits, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleanForModel(v, max, hits, k)]));
  }
  return value;
};

/**
 * "[Card: …]" lines in the history come only from the app (services/actions/history.js).
 * The same text typed by a user, or written by the model, is changed to "(Card: …"
 * so it can't pass as a real card status, e.g. a fake "APPROVED".
 */
export const neutralizeCardLines = (text) => text.replace(/\[\s*card\s*:/gi, "(Card:");
