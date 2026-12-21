/**
 * Loads one user's data and runs the pure cash flow engine. The Cash Flow
 * page, the dashboard card and the chat tools all come through here, so the
 * same inputs on the same day give the same numbers (spec 0002).
 */
import { findBalance, listIgnores } from "../../models/CashFlow.js";
import { findEarliestUsableTimestamp, findTransactionsSince } from "../../models/Transactions.js";
import { startOfDay } from "../../utils/toolArgs.js";
import { addDays, daysBetween, istDay } from "./days.js";
import { currentBalance, forecast } from "./forecast.js";
import { WINDOW_DAYS, detectRecurring } from "./recurring.js";
import { simulate } from "./simulate.js";

export const MIN_HISTORY_DAYS = 60;
export const MAX_BALANCE = 10_000_000;

/** A balance in ₹: a finite number, at most 2 decimals, |amount| ≤ ₹1 crore. Null when invalid. */
export const parseBalance = (value) => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > MAX_BALANCE) return null;
  if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) return null;
  return Math.round(n * 100) / 100;
};

/**
 * @param {string} userId - from the verified token
 * @param {{ balance?: number|null, now?: number }} [options] - balance: stated in chat,
 *   used as the current balance for this answer only
 * @returns {Promise<{ status: "ok"|"no_balance"|"not_enough_history", today, balance, historyDays?,
 *   ignores?, series?, forecast? }>}
 */
export const loadCashFlow = async (userId, { balance: stated = null, now = Date.now() } = {}) => {
  const today = istDay(new Date(now).toISOString());
  const [saved, earliest, ignores] = await Promise.all([
    findBalance(userId),
    findEarliestUsableTimestamp(userId),
    listIgnores(userId),
  ]);

  if (stated == null && !saved) return { status: "no_balance", today, balance: null };

  const historyStart = earliest ? istDay(earliest) : null;
  const historyDays = historyStart ? daysBetween(historyStart, today) : 0;
  const baseBalance = stated != null
    ? { amount: stated, asOf: null, source: "stated" }
    : { amount: saved.amount, asOf: saved.asOf, source: "saved" };

  if (historyDays < MIN_HISTORY_DAYS) {
    let current = stated;
    if (stated == null) current = currentBalance(saved, await findTransactionsSince(userId, saved.asOf), now);
    return { status: "not_enough_history", today, balance: { ...baseBalance, current }, historyDays, ignores };
  }

  const windowStart = startOfDay(addDays(today, -WINDOW_DAYS));
  const since = saved && stated == null && Date.parse(saved.asOf) < Date.parse(windowStart) ? saved.asOf : windowStart;
  const allRows = await findTransactionsSince(userId, since);
  const current = stated ?? currentBalance(saved, allRows, now);

  const usableRows = allRows.filter((t) => !t.isSuspicious);
  const series = detectRecurring(usableRows, today, new Set(ignores.map((i) => i.seriesKey)));
  const fc = forecast({ balance: current, allRows, usableRows, series, today, now, historyStart });

  return { status: "ok", today, balance: { ...baseBalance, current }, historyDays, ignores, series, forecast: fc };
};

const seriesView = ({ ids, ...s }) => ({ ...s, transactionCount: ids.length }); // eslint-disable-line no-unused-vars

/** GET /api/cashflow/forecast response. */
export const forecastView = (data) => {
  const balance = data.balance && {
    amount: data.balance.amount,
    asOf: data.balance.asOf,
    current: data.balance.current,
  };
  if (data.status === "no_balance") return { status: data.status, today: data.today, balance: null };
  if (data.status === "not_enough_history") {
    return { status: data.status, today: data.today, balance, historyDays: data.historyDays, minHistoryDays: MIN_HISTORY_DAYS };
  }
  const fc = data.forecast;
  return {
    status: "ok",
    today: data.today,
    balance,
    historyDays: data.historyDays,
    recurring: data.series.filter((s) => !s.ignored).map(seriesView),
    ignored: data.ignores.map(({ seriesKey, label }) => ({ seriesKey, label })),
    monthEnd: fc.monthEnd,
    daily: fc.daily,
    monthly: fc.monthly,
    buffer: fc.buffer,
    monthlyIncome: fc.monthlyIncome,
    verdict: fc.verdict,
    lowest: fc.lowest,
    upcoming: fc.upcoming.slice(0, 10),
    spending: {
      from: fc.model.from,
      to: fc.model.to,
      weekday: Math.round(fc.model.weekday.mean),
      weekend: Math.round(fc.model.weekend.mean),
    },
  };
};

/** Runs validated scenarios against a loaded forecast (status ok). */
export const simulateLoaded = (data, scenarios) =>
  simulate(
    {
      balance: data.balance.current,
      model: data.forecast.model,
      series: data.series.filter((s) => !s.ignored),
      buffer: data.forecast.buffer,
      monthlyIncome: data.forecast.monthlyIncome,
      today: data.today,
    },
    scenarios
  );
