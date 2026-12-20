/**
 * Argument parsing shared by the chat tools (utils/financeTools.js) and the
 * "Show your work" endpoint (services/evidence.js), so both read the same
 * filters the same way. Bad values throw ToolArgError.
 *
 * Dates are calendar days in India time (YYYY-MM-DD), `to` is inclusive.
 */

const TZ = "+05:30"; // the app's data is INR / India-local
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class ToolArgError extends Error {}

export const parseDate = (value, field) => {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !DATE_RE.test(value) || Number.isNaN(Date.parse(value))) {
    throw new ToolArgError(`${field} must be a date like 2026-03-31`);
  }
  return value;
};

export const requireDate = (value, field) => {
  const d = parseDate(value, field);
  if (!d) throw new ToolArgError(`${field} is required (YYYY-MM-DD)`);
  return d;
};

export const checkRange = (from, to, fromField = "from", toField = "to") => {
  if (from && to && from > to) throw new ToolArgError(`${fromField} must be on or before ${toField}`);
};

// Start of `day` in IST, and start of the day AFTER `day` (so `to` is inclusive).
export const startOfDay = (day) => (day ? `${day}T00:00:00${TZ}` : null);
export const endOfDay = (day) => {
  if (!day) return null;
  const next = new Date(`${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return `${next.toISOString().slice(0, 10)}T00:00:00${TZ}`;
};

// "2026-11-08": the India calendar day a stored UTC timestamp falls on.
export const istDay = (timestamp) =>
  timestamp ? new Date(timestamp).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : null;

// Today as an India calendar day, "2026-12-20".
export const todayIST = () => istDay(new Date());

// "2026-12" → "2026-12-31"
export const lastDayOfMonth = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

export const oneOf = (value, allowed, field, fallback) => {
  if (value == null || value === "") return fallback;
  if (!allowed.includes(value)) throw new ToolArgError(`${field} must be one of: ${allowed.join(", ")}`);
  return value;
};

export const clampInt = (value, min, max, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? fallback : Math.min(Math.max(n, min), max);
};

export const optNumber = (value, field) => {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new ToolArgError(`${field} must be a number`);
  return n;
};

// Free-text filters: trimmed, length-capped, LIKE wildcards stripped so the
// model can't turn "exact category" into "match everything".
export const optText = (value, field) => {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new ToolArgError(`${field} must be a string`);
  const clean = value.replace(/[%_*\\]/g, "").trim().slice(0, 80);
  return clean || null;
};
