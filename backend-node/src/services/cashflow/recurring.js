/**
 * Finds recurring payments (salary, rent, subscriptions, EMIs) with plain
 * rules that can be explained to the user (spec 0002, AC-4, AC-5, AC-7). Pure:
 * no database, so the app and src/scripts/evalForecast.js run the same code.
 */
import {
  addDays, addMonths, clampedDay, dayOfMonth, daysBetween, istDay, median, monthOf, round2,
} from "./days.js";

export const WINDOW_DAYS = 180;
const MIN_OCCURRENCES = 3;
const CADENCES = {
  weekly: { gap: [6, 8], days: 7 },
  monthly: { gap: [26, 35], days: 31 },
};
const GAP_SHARE = 0.75;
const AMOUNT_SHARE = 0.8;
export const FIXED_TOLERANCE = 0.15;
export const VARIABLE_TOLERANCE = 0.5;
const ACTIVE_GRACE_DAYS = 10;
const LAST_N = 3;
/** A due date not seen by now is still counted, until this many days after it. */
export const LATE_DAYS = 7;

/** "Rent - Landlord (NEFT)" → "rent landlord neft". Empty when nothing is left. */
export const normalizeMerchant = (text) =>
  (text ?? "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();

/** "debit:netflix", or null when the merchant normalizes to nothing. */
export const seriesKey = (type, merchant) => {
  const name = normalizeMerchant(merchant);
  return name ? `${type}:${name}` : null;
};

export const SERIES_KEY_RE = /^(debit|credit):[a-z ]{1,80}$/;

const merchantOf = (tx) => (tx.merchant && tx.merchant.trim() ? tx.merchant : tx.name);

const within = (value, centre, tolerance) => Math.abs(value - centre) <= tolerance * centre;
const share = (values, test) => values.filter(test).length / values.length;

/** Monthly equivalent of a series' expected amount. */
export const monthlyAmount = (series) =>
  series.cadence === "weekly" ? (series.amount * 52) / 12 : series.amount;

/**
 * Due dates after the series' latest occurrence, up to `to`. Monthly series
 * fall on the day of month of the latest occurrence (clamped), weekly ones
 * every 7 days after it. An occurrence within 5 days either side of a due date
 * makes it seen; since the dates are counted from the latest occurrence, every
 * date returned here is still unseen.
 */
export const dueDatesAfterLast = (series, to) => {
  const out = [];
  if (series.cadence === "weekly") {
    for (let d = addDays(series.lastDate, 7); d <= to; d = addDays(d, 7)) out.push(d);
    return out;
  }
  const dom = dayOfMonth(series.lastDate);
  for (let m = addMonths(monthOf(series.lastDate), 1); ; m = addMonths(m, 1)) {
    const d = clampedDay(m, dom);
    if (d > to) return out;
    out.push(d);
  }
};

/**
 * Where each unseen due date lands in a projection that starts tomorrow (AC-7):
 * future dates stay put, dates due today or up to 7 days ago move to tomorrow
 * (late when already past), older ones are skipped for that period.
 *
 * @returns {Array<{ due: string, on: string, late: boolean }>}
 */
export const scheduleDueDates = (series, today, to) => {
  const tomorrow = addDays(today, 1);
  return dueDatesAfterLast(series, to < tomorrow ? tomorrow : to)
    .filter((due) => daysBetween(due, today) <= LATE_DAYS)
    .map((due) => ({ due, on: due > today ? due : tomorrow, late: due < today }))
    .filter((d) => d.on <= to);
};

const analyse = (key, txs, today) => {
  const sorted = [...txs].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  if (sorted.length < MIN_OCCURRENCES) return null;

  const days = sorted.map((t) => istDay(t.timestamp));
  const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d));
  const medianGap = median(gaps);
  const cadence = Object.keys(CADENCES).find((c) => {
    const [lo, hi] = CADENCES[c].gap;
    return medianGap >= lo && medianGap <= hi;
  });
  if (!cadence) return null;
  const [lo, hi] = CADENCES[cadence].gap;
  if (share(gaps, (g) => g >= lo && g <= hi) < GAP_SHARE) return null;

  const amounts = sorted.map((t) => t.amount);
  const centre = median(amounts);
  const kind = share(amounts, (a) => within(a, centre, FIXED_TOLERANCE)) >= AMOUNT_SHARE ? "fixed"
    : share(amounts, (a) => within(a, centre, VARIABLE_TOLERANCE)) >= AMOUNT_SHARE ? "variable"
      : null;
  if (!kind) return null;

  const lastDate = days.at(-1);
  if (daysBetween(lastDate, today) > CADENCES[cadence].days + ACTIVE_GRACE_DAYS) return null;

  const latest = sorted.at(-1);
  const series = {
    key,
    label: merchantOf(latest).trim().slice(0, 120),
    type: latest.type,
    cadence,
    kind,
    amount: round2(median(amounts.slice(-LAST_N))),
    occurrences: sorted.length,
    total: round2(amounts.reduce((sum, a) => sum + a, 0)),
    ids: sorted.map((t) => t._id),
    firstDate: days[0],
    lastDate,
    reason: `${sorted.length} times, about every ${Math.round(medianGap)} days, amount ${kind === "fixed" ? "steady" : "varies"}`,
  };
  const next = scheduleDueDates(series, today, addDays(today, 400))[0];
  return { ...series, nextDate: next?.on ?? null, dueDate: next?.due ?? null, late: next?.late ?? false };
};

/**
 * Active recurring series in the usable rows of the last 180 days. Inactive
 * series are dropped, so their rows count as everyday spending.
 *
 * @param {object[]} rows - app shape, usable rows only (is_suspicious false)
 * @param {string} today - India time day
 * @param {Set<string>} [ignoredKeys]
 * @returns {object[]} each with `ignored` set, ordered by next date
 */
export const detectRecurring = (rows, today, ignoredKeys = new Set()) => {
  const from = addDays(today, -WINDOW_DAYS);
  const groups = new Map();
  for (const tx of rows) {
    const day = istDay(tx.timestamp);
    if (day < from || day > today) continue;
    const key = seriesKey(tx.type, merchantOf(tx));
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }

  return [...groups]
    .map(([key, txs]) => analyse(key, txs, today))
    .filter(Boolean)
    .map((s) => ({ ...s, ignored: ignoredKeys.has(s.key) }))
    .sort((a, b) => (a.nextDate ?? "").localeCompare(b.nextDate ?? "") || b.amount - a.amount);
};
