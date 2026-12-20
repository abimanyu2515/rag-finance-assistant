// {{placeholder}} dates in eval/questions.json, shared by evalChat.js and checkEvidence.js.

// ─── Dates (IST calendar days, same convention as the tools) ────────────

const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const ymd = (d) => d.toISOString().slice(0, 10);
export const dateTokens = () => {
  const today = istToday();
  const [y, m] = today.split("-").map(Number);
  const first = (yy, mm) => new Date(Date.UTC(yy, mm - 1, 1));
  const last = (yy, mm) => new Date(Date.UTC(yy, mm, 0));
  const d30 = new Date(`${today}T00:00:00Z`);
  d30.setUTCDate(d30.getUTCDate() - 29);
  return {
    today,
    this_month_start: ymd(first(y, m)),
    last_month_start: ymd(first(y, m - 1)),
    last_month_end: ymd(last(y, m - 1)),
    prev_month_start: ymd(first(y, m - 2)),
    prev_month_end: ymd(last(y, m - 2)),
    year_start: `${y}-01-01`,
    last_30_start: ymd(d30),
    // "by June": the last day of the next June on or after today
    next_june_end: `${today <= `${y}-06-30` ? y : y + 1}-06-30`,
  };
};

export const resolve = (value, tokens) =>
  typeof value === "string" ? value.replace(/\{\{(\w+)\}\}/g, (_, k) => tokens[k] ?? `{{${k}}}`) : value;
