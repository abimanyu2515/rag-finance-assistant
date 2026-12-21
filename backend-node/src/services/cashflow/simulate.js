/**
 * "Can I afford this?": adds a purchase to the projection and judges the
 * lowest expected balance (spec 0002, AC-10 to AC-12). Pure; never writes.
 */
import { addMonths, clampedDay, dayOfMonth, lastDayOfMonth, monthOf, round2 } from "./days.js";
import { lowestPoint, monthEnds, outlookEnd, projectDays, verdictFor } from "./forecast.js";

export const TENURES = [3, 6, 9, 12, 18, 24];
export const MAX_PRICE = 10_000_000;
export const MAX_RATE = 36;
export const MAX_SCENARIOS = 3;
/** Instalment at or above this share of monthly recurring income is highlighted. */
export const EMI_INCOME_WARN = 40;
const LABEL_MAX = 60;

export class ScenarioError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

const num = (value, field) => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new ScenarioError(field, `${field} must be a number`);
  return n;
};

const optNum = (value, field, fallback) => (value == null || value === "" ? fallback : num(value, field));

/**
 * Checks one scenario and fills in the defaults (AC-10).
 * @returns {{ label: string|null, price, mode, tenureMonths?, annualRate?, downPayment?, processingFee? }}
 * @throws {ScenarioError} naming the field
 */
export const validateScenario = (input) => {
  if (!input || typeof input !== "object") throw new ScenarioError("scenario", "scenario must be an object");

  const price = num(input.price, "price");
  if (price < 1 || price > MAX_PRICE) throw new ScenarioError("price", "price must be between ₹1 and ₹1,00,00,000");

  if (input.mode !== "one_time" && input.mode !== "emi") throw new ScenarioError("mode", "mode must be one_time or emi");

  let label = null;
  if (input.label != null && input.label !== "") {
    if (typeof input.label !== "string") throw new ScenarioError("label", "label must be text");
    label = input.label.trim().slice(0, LABEL_MAX) || null;
  }

  if (input.mode === "one_time") return { label, price: round2(price), mode: "one_time" };

  if (input.tenureMonths == null || input.tenureMonths === "") {
    throw new ScenarioError("tenureMonths", "tenure is required for EMI");
  }
  const tenureMonths = num(input.tenureMonths, "tenureMonths");
  if (!TENURES.includes(tenureMonths)) throw new ScenarioError("tenureMonths", `tenure must be one of ${TENURES.join(", ")} months`);

  const annualRate = optNum(input.annualRate, "annualRate", 0);
  if (annualRate < 0 || annualRate > MAX_RATE) throw new ScenarioError("annualRate", `interest rate must be between 0 and ${MAX_RATE}%`);

  const downPayment = optNum(input.downPayment, "downPayment", 0);
  if (downPayment < 0 || downPayment >= price) throw new ScenarioError("downPayment", "down payment must be at least 0 and less than the price");

  const processingFee = optNum(input.processingFee, "processingFee", 0);
  if (processingFee < 0 || processingFee > price) throw new ScenarioError("processingFee", "processing fee must be between 0 and the price");

  return {
    label,
    price: round2(price),
    mode: "emi",
    tenureMonths,
    annualRate,
    downPayment: round2(downPayment),
    processingFee: round2(processingFee),
  };
};

/** Monthly instalment, rounded to the rupee (AC-11). */
export const emi = (principal, yearlyRate, months) => {
  const r = yearlyRate / 12 / 100;
  if (r === 0) return Math.round(principal / months);
  const f = (1 + r) ** months;
  return Math.round((principal * r * f) / (f - 1));
};

/** Cost figures of a validated scenario. */
export const scenarioCost = (s) => {
  if (s.mode === "one_time") return { totalCost: s.price };
  const principal = s.price - s.downPayment;
  const instalment = emi(principal, s.annualRate, s.tenureMonths);
  return {
    principal: round2(principal),
    emi: instalment,
    totalInterest: round2(Math.max(0, instalment * s.tenureMonths - principal)),
    totalCost: round2(instalment * s.tenureMonths + s.downPayment + s.processingFee),
  };
};

/**
 * Dated one off debits (negative amounts) of a validated scenario. One time:
 * the price today. EMI: down payment and fee today, then an instalment on
 * today's day of month (clamped) for n months, starting next month.
 */
export const scenarioFlows = (s, today) => {
  if (s.mode === "one_time") return [{ date: today, amount: -s.price, what: "purchase" }];
  const flows = [];
  if (s.downPayment > 0) flows.push({ date: today, amount: -s.downPayment, what: "down_payment" });
  if (s.processingFee > 0) flows.push({ date: today, amount: -s.processingFee, what: "processing_fee" });
  const { emi: instalment } = scenarioCost(s);
  const dom = dayOfMonth(today);
  for (let i = 1; i <= s.tenureMonths; i++) {
    flows.push({ date: clampedDay(addMonths(monthOf(today), i), dom), amount: -instalment, what: "instalment" });
  }
  return flows;
};

/** Horizon end: 6 months, or the last instalment month when that is later. */
export const horizonFor = (flows, today) => {
  const sixMonths = outlookEnd(today);
  const last = flows.reduce((max, f) => (f.date > max ? f.date : max), today);
  const lastMonthEnd = lastDayOfMonth(monthOf(last));
  return lastMonthEnd > sixMonths ? lastMonthEnd : sixMonths;
};

const monthsBetween = (today, end) => {
  const [y1, m1] = monthOf(today).split("-").map(Number);
  const [y2, m2] = monthOf(end).split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};

/**
 * Judges the baseline and each scenario against the forecast's buffer.
 *
 * @param {{ balance, model, series, buffer, monthlyIncome, today }} base - from forecast()
 *   (series: active, non ignored)
 * @param {object[]} scenarios - validated
 */
export const simulate = (base, scenarios) => {
  const { balance, model, series, buffer, monthlyIncome, today } = base;
  const monthEndDate = lastDayOfMonth(monthOf(today));
  const flowsOf = scenarios.map((s) => scenarioFlows(s, today));
  const horizon = flowsOf.reduce((max, flows) => {
    const h = horizonFor(flows, today);
    return h > max ? h : max;
  }, outlookEnd(today));

  const baselinePoints = projectDays({ balance, series, model, today, to: horizon });
  const baseLowest = lowestPoint(baselinePoints);

  return {
    baseline: { verdict: verdictFor(baseLowest.balance, buffer), lowest: baseLowest },
    buffer,
    monthlyIncome,
    scenarios: scenarios.map((s, i) => {
      const flows = flowsOf[i];
      const end = horizonFor(flows, today);
      const points = projectDays({ balance, series, model, today, to: end, extraFlows: flows });
      const lowest = lowestPoint(points);
      const cost = scenarioCost(s);
      return {
        ...s,
        ...cost,
        horizonEnd: end,
        verdict: verdictFor(lowest.balance, buffer),
        lowest,
        emiToIncome: cost.emi != null && monthlyIncome ? Math.round((cost.emi / monthlyIncome) * 1000) / 10 : null,
        monthly: monthEnds(points, today, monthsBetween(today, end)),
        daily: points.filter((p) => p.date <= monthEndDate).map(({ date, expected }) => ({ date, expected })),
      };
    }),
  };
};
