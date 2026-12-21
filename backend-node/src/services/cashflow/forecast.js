/**
 * Projects the bank balance forward from the current balance (spec 0002,
 * AC-6, AC-8, AC-9, AC-12). Pure, shared by the API, the chat tools and the
 * eval script.
 *
 * expected = current balance + recurring credits due − recurring debits due
 *            − predicted everyday spending
 * The 80% band widens with the everyday spending variance only; recurring
 * amounts add none.
 */
import {
  addDays, addMonths, eachDay, isDateOnly, isWeekend, istDay, lastDayOfMonth, monthOf, round2, signed,
} from "./days.js";
import { monthlyAmount, scheduleDueDates } from "./recurring.js";

export const SPEND_WINDOW_DAYS = 90;
export const OUTLOOK_MONTHS = 6;
/** z for an 80% two sided band. */
export const BAND_Z = 1.28;

const stats = (values) => {
  if (values.length === 0) return { mean: 0, sd: 0, days: 0 };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.length > 1
    ? values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1)
    : 0;
  return { mean, sd: Math.sqrt(variance), days: values.length };
};

/**
 * Everyday spending per day: the mean and standard deviation of daily totals
 * of usable debits outside the active, non ignored series, over the last 90
 * complete days (fewer when the history is shorter), weekdays and weekends
 * apart. Days without spending count as ₹0.
 *
 * @param {object[]} usableRows - app shape, is_suspicious false
 * @param {Set<string>} recurringIds - ids of rows in active, non ignored series
 * @param {string} today
 * @param {string} [historyStart] - day of the earliest usable transaction
 */
export const dailySpendModel = (usableRows, recurringIds, today, historyStart) => {
  const to = addDays(today, -1);
  const earliest = historyStart ?? usableRows.reduce((min, t) => {
    const d = istDay(t.timestamp);
    return !min || d < min ? d : min;
  }, null) ?? today;
  const windowStart = addDays(today, -SPEND_WINDOW_DAYS);
  const from = earliest > windowStart ? earliest : windowStart;

  const totals = new Map();
  let total = 0;
  let count = 0;
  for (const tx of usableRows) {
    if (tx.type !== "debit" || recurringIds.has(tx._id)) continue;
    const d = istDay(tx.timestamp);
    if (d < from || d > to) continue;
    totals.set(d, (totals.get(d) ?? 0) + tx.amount);
    total += tx.amount;
    count += 1;
  }

  const weekday = [];
  const weekend = [];
  for (const d of from <= to ? eachDay(from, to) : []) (isWeekend(d) ? weekend : weekday).push(totals.get(d) ?? 0);
  const wd = stats(weekday);
  const we = stats(weekend);
  // A bucket with no days (very short history) borrows the other one.
  return {
    from,
    to,
    total: round2(total),
    count,
    weekday: wd.days ? wd : we,
    weekend: we.days ? we : wd,
  };
};

const bucket = (model, day) => (isWeekend(day) ? model.weekend : model.weekday);

/** Recurring flows of the active, non ignored series from tomorrow to `to`. */
export const recurringSchedule = (series, today, to) =>
  series
    .filter((s) => !s.ignored)
    .flatMap((s) => scheduleDueDates(s, today, to).map(({ due, on, late }) => ({
      date: on, due, late, key: s.key, label: s.label, type: s.type, amount: s.amount,
    })))
    .sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

/**
 * Daily projection from today (day 0, no variance) to `to`.
 *
 * @param {{ balance: number, series: object[], model: object, today: string, to: string,
 *   extraFlows?: Array<{ date: string, amount: number }> }} input
 *   extraFlows are signed; any dated today or earlier leaves the balance today
 * @returns {Array<{ date, expected, low, high }>}
 */
export const projectDays = ({ balance, series, model, today, to, extraFlows = [] }) => {
  const flows = new Map();
  const addFlow = (date, amount) => flows.set(date, (flows.get(date) ?? 0) + amount);
  for (const f of recurringSchedule(series, today, to)) addFlow(f.date, f.type === "credit" ? f.amount : -f.amount);
  let expected = balance;
  for (const f of extraFlows) {
    if (f.date <= today) expected += f.amount;
    else addFlow(f.date, f.amount);
  }

  const points = [{ date: today, expected: round2(expected), low: round2(expected), high: round2(expected) }];
  let variance = 0;
  for (let d = addDays(today, 1); d <= to; d = addDays(d, 1)) {
    const { mean, sd } = bucket(model, d);
    expected += (flows.get(d) ?? 0) - mean;
    variance += sd * sd;
    const spread = BAND_Z * Math.sqrt(variance);
    points.push({ date: d, expected: round2(expected), low: round2(expected - spread), high: round2(expected + spread) });
  }
  return points;
};

/**
 * The saved balance rolled forward (AC-1): plus credits, minus debits, of every
 * row (flagged ones too) after `asOf` and not after `now`. Date only rows count
 * when their India time date is after the India time date of `asOf`.
 *
 * @param {{ amount: number, asOf: string }} saved
 * @param {object[]} allRows
 * @param {number} now - ms
 */
export const currentBalance = (saved, allRows, now) => {
  const asOfMs = Date.parse(saved.asOf);
  const asOfDay = istDay(saved.asOf);
  const today = istDay(new Date(now).toISOString());
  let balance = saved.amount;
  for (const tx of allRows) {
    const ms = Date.parse(tx.timestamp);
    const counts = isDateOnly(tx.timestamp)
      ? istDay(tx.timestamp) > asOfDay && istDay(tx.timestamp) <= today
      : ms > asOfMs && ms <= now;
    if (counts) balance += signed(tx);
  }
  return round2(balance);
};

/** Green, amber or red for the lowest expected balance (AC-12). */
export const verdictFor = (lowestBalance, buffer) =>
  lowestBalance < 0 ? "red" : lowestBalance < buffer ? "amber" : "green";

/** Lowest expected point (first one on a tie) and the lowest low band. */
export const lowestPoint = (points) => {
  let lowest = points[0];
  let lowBand = points[0].low;
  for (const p of points) {
    if (p.expected < lowest.expected) lowest = p;
    if (p.low < lowBand) lowBand = p.low;
  }
  return { date: lowest.date, balance: lowest.expected, lowBand };
};

export const outlookEnd = (today, months = OUTLOOK_MONTHS) => lastDayOfMonth(addMonths(monthOf(today), months));

/** Month end points of the next `months` months. */
export const monthEnds = (points, today, months = OUTLOOK_MONTHS) => {
  const byDate = new Map(points.map((p) => [p.date, p]));
  return Array.from({ length: months }, (_, i) => {
    const month = addMonths(monthOf(today), i + 1);
    const p = byDate.get(lastDayOfMonth(month));
    return p && { month, expected: p.expected, low: p.low, high: p.high };
  }).filter(Boolean);
};

/** Σ monthly equivalents of active, non ignored series of one type. */
export const monthlyTotal = (series, type) =>
  round2(series.filter((s) => !s.ignored && s.type === type).reduce((sum, s) => sum + monthlyAmount(s), 0));

/**
 * Balance at the end of each day this month up to today, worked backwards from
 * the current balance by undoing each later day's transactions (all rows).
 */
export const actualLine = (balance, allRows, today, now) => {
  const monthStart = `${monthOf(today)}-01`;
  const net = new Map();
  for (const tx of allRows) {
    if (Date.parse(tx.timestamp) > now) continue;
    const d = istDay(tx.timestamp);
    if (d <= monthStart || d > today) continue;
    net.set(d, (net.get(d) ?? 0) + signed(tx));
  }
  const out = [];
  let value = balance;
  for (let d = today; d >= monthStart; d = addDays(d, -1)) {
    out.push({ date: d, actual: round2(value) });
    value -= net.get(d) ?? 0;
  }
  return out.reverse();
};

/**
 * The whole forecast for one user and day.
 *
 * @param {{ balance: number, allRows: object[], usableRows: object[], series: object[],
 *   today: string, now: number, historyStart?: string }} input
 *   series: active series from detectRecurring, ignored ones included (flagged)
 */
export const forecast = ({ balance, allRows, usableRows, series, today, now, historyStart }) => {
  const active = series.filter((s) => !s.ignored);
  const recurringIds = new Set(active.flatMap((s) => s.ids));
  const model = dailySpendModel(usableRows, recurringIds, today, historyStart);
  const end = outlookEnd(today);
  const points = projectDays({ balance, series: active, model, today, to: end });

  const monthEndDate = lastDayOfMonth(monthOf(today));
  const monthEnd = points.find((p) => p.date === monthEndDate);

  const projected = new Map(points.filter((p) => p.date <= monthEndDate).map((p) => [p.date, p]));
  const daily = actualLine(balance, allRows, today, now);
  for (const row of daily) {
    const p = projected.get(row.date);
    if (p) Object.assign(row, { expected: p.expected, low: p.low, high: p.high });
  }
  for (const p of projected.values()) {
    if (p.date > today) daily.push({ date: p.date, expected: p.expected, low: p.low, high: p.high });
  }

  const buffer = monthlyTotal(active, "debit");
  const income = monthlyTotal(active, "credit");
  const lowest = lowestPoint(points);

  return {
    balance: round2(balance),
    model,
    points,
    monthEnd: { date: monthEndDate, expected: monthEnd.expected, low: monthEnd.low, high: monthEnd.high },
    daily,
    monthly: monthEnds(points, today),
    buffer,
    monthlyIncome: income > 0 ? income : null,
    verdict: verdictFor(lowest.balance, buffer),
    lowest,
    upcoming: recurringSchedule(active, today, end),
  };
};
