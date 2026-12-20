// Text helpers for card summaries, history lines and template follow ups.

/** ₹5,000 or ₹1,234.50, Indian digit grouping */
export const rupees = (n) =>
  `₹${Math.abs(Number(n)).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** "2027-06-30" → "30 Jun 2027" (a plain IST day, formatted in UTC so nothing shifts it) */
export const fmtDay = (day) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
