/**
 * Calendar day helpers for the cash flow engine. A day is an India time date
 * string, "2026-12-21". Arithmetic runs on the UTC fields of a Date, so the
 * server's own time zone never matters.
 */
import { istDay, lastDayOfMonth } from "../../utils/toolArgs.js";

export { istDay, lastDayOfMonth };

const DAY_MS = 86_400_000;

const toUTC = (day) => Date.parse(`${day}T00:00:00Z`);
const fromUTC = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (day, n) => fromUTC(toUTC(day) + n * DAY_MS);

/** Whole days from a to b (b − a). */
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY_MS);

/** Saturday or Sunday. */
export const isWeekend = (day) => {
  const dow = new Date(toUTC(day)).getUTCDay();
  return dow === 0 || dow === 6;
};

export const monthOf = (day) => day.slice(0, 7);
export const dayOfMonth = (day) => Number(day.slice(8, 10));

/** "2026-12" + 2 → "2027-02" */
export const addMonths = (month, n) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

/** The given day of `month`, clamped to the month's last day. */
export const clampedDay = (month, dom) => {
  const last = lastDayOfMonth(month);
  return `${month}-${String(Math.min(dom, dayOfMonth(last))).padStart(2, "0")}`;
};

/** Every day from a to b, both included. */
export const eachDay = (a, b) => {
  const out = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
};

// Plaid sends a date without a time, stored as exactly 00:00 UTC.
export const isDateOnly = (timestamp) => Date.parse(timestamp) % DAY_MS === 0;

export const round2 = (n) => Math.round(n * 100) / 100;

export const median = (values) => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** +amount for a credit, −amount for a debit. */
export const signed = (tx) => (tx.type === "credit" ? tx.amount : -tx.amount);
