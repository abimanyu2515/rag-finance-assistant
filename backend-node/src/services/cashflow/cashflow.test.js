import assert from "node:assert/strict";
import { test } from "node:test";
import { generateDemoTransactions } from "../demoData.js";
import { addDays, istDay } from "./days.js";
import {
  actualLine, currentBalance, dailySpendModel, forecast, projectDays, verdictFor,
} from "./forecast.js";
import { detectRecurring, normalizeMerchant, seriesKey } from "./recurring.js";
import { emi, scenarioCost, scenarioFlows, simulate, validateScenario, ScenarioError } from "./simulate.js";

// A row on an India time day at 10 AM.
let nextId = 0;
const tx = (day, type, merchant, amount, extra = {}) => ({
  _id: `t${nextId++}`,
  type,
  merchant,
  name: merchant,
  amount,
  timestamp: new Date(`${day}T10:00:00+05:30`).toISOString(),
  ...extra,
});
const monthly = (merchant, type, amounts, firstDay = "2026-07-03") =>
  amounts.map((amount, i) => {
    const d = new Date(`${firstDay}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + i);
    return tx(d.toISOString().slice(0, 10), type, merchant, amount);
  });

// ─── Recurring detection ────────────────────────────────────────────────

test("merchant names normalize to letters and single spaces", () => {
  assert.equal(normalizeMerchant("Rent - Landlord (NEFT)"), "rent landlord neft");
  assert.equal(normalizeMerchant("  Domino's   Pizza 24x7 "), "dominos pizza x");
  assert.equal(normalizeMerchant("1234 !!"), "");
  assert.equal(seriesKey("debit", "Netflix"), "debit:netflix");
  assert.equal(seriesKey("debit", "123"), null);
});

test("a steady monthly bill is a fixed series with a next date and a reason", () => {
  const rows = monthly("Netflix", "debit", [649, 649, 649, 649, 649, 649], "2026-07-15");
  const [s] = detectRecurring(rows, "2026-12-21");
  assert.equal(s.key, "debit:netflix");
  assert.equal(s.cadence, "monthly");
  assert.equal(s.kind, "fixed");
  assert.equal(s.amount, 649);
  assert.equal(s.nextDate, "2027-01-15");
  assert.equal(s.late, false);
  assert.match(s.reason, /^6 times, about every 3\d days, amount steady$/);
});

test("rent rising 20% stays one series and the expected amount follows it", () => {
  const rows = monthly("Rent", "debit", [20000, 20000, 20000, 20000, 24000, 24000]);
  const [s] = detectRecurring(rows, "2026-12-21");
  assert.equal(s.kind, "variable");
  assert.equal(s.amount, 24000); // median of the last 3
});

test("a variable bill (₹2,500 to ₹4,600) is a variable monthly series", () => {
  const rows = monthly("Tata Power Electricity", "debit", [2500, 4600, 3100, 3900, 2800, 4400], "2026-07-08");
  const [s] = detectRecurring(rows, "2026-12-21");
  assert.equal(s.kind, "variable");
  assert.equal(s.cadence, "monthly");
});

test("too wide amounts, too few rows, irregular gaps and stale series are not recurring", () => {
  const wide = monthly("Amazon", "debit", [100, 3000, 400, 9000, 250]);
  const few = monthly("Gym", "debit", [999, 999]);
  const irregular = ["2026-09-01", "2026-09-04", "2026-10-20", "2026-10-22", "2026-12-01"].map((d) => tx(d, "debit", "Uber", 300));
  const stale = monthly("Old Sub", "debit", [199, 199, 199, 199], "2026-06-10"); // last 2026-09-10
  assert.deepEqual(detectRecurring([...wide, ...few, ...irregular, ...stale], "2026-12-21"), []);
});

test("weekly series are found and recur every 7 days", () => {
  const rows = [0, 7, 14, 21, 28].map((n) => tx(addDays("2026-11-16", n), "debit", "Weekly Veggies", 500));
  const [s] = detectRecurring(rows, "2026-12-16");
  assert.equal(s.cadence, "weekly");
  assert.equal(s.nextDate, "2026-12-21");
});

test("a bill due on the 3rd and unpaid is late on the 9th and skipped on the 11th", () => {
  const rows = monthly("Rent", "debit", [22000, 22000, 22000, 22000, 22000], "2026-07-03"); // last 2026-11-03
  const [late] = detectRecurring(rows, "2026-12-09");
  assert.equal(late.late, true);
  assert.equal(late.nextDate, "2026-12-10"); // tomorrow
  assert.equal(late.dueDate, "2026-12-03");

  const [skipped] = detectRecurring(rows, "2026-12-11");
  assert.equal(skipped.late, false);
  assert.equal(skipped.nextDate, "2027-01-03");
});

test("ignored series are flagged, not dropped", () => {
  const rows = monthly("Netflix", "debit", [649, 649, 649, 649]);
  const [s] = detectRecurring(rows, "2026-10-21", new Set(["debit:netflix"]));
  assert.equal(s.ignored, true);
});

test("every demo persona's recurring items are detected and active", () => {
  for (const persona of ["student", "young_professional", "family"]) {
    const now = new Date("2026-12-21T18:00:00+05:30");
    const rows = generateDemoTransactions({ persona, months: 4, seed: 3, now })
      .filter((t) => !t.isFraud)
      .map((t, i) => ({ ...t, _id: String(i) }));
    const found = new Set(detectRecurring(rows, istDay(now.toISOString())).map((s) => s.key));
    const expected = new Set(rows.filter((t) => t.isRecurring).map((t) => t.recurringKey));
    assert.ok(expected.size >= 4, persona);
    for (const key of expected) assert.ok(found.has(key), `${persona}: ${key} not detected`);
  }
});

// ─── Balance and forecast ───────────────────────────────────────────────

test("the saved balance rolls forward only with rows after as_of", () => {
  const saved = { amount: 50000, asOf: "2026-12-10T12:00:00+05:30" };
  const now = Date.parse("2026-12-21T12:00:00+05:30");
  const rows = [
    tx("2026-12-09", "debit", "Before", 999),
    tx("2026-12-15", "debit", "After", 2000),
    tx("2026-12-16", "credit", "Refund", 500),
    tx("2026-12-15", "debit", "Flagged", 100, { isSuspicious: true }),
    { _id: "future", type: "debit", amount: 7000, timestamp: "2026-12-25T10:00:00+05:30" },
    { _id: "plaid-same-day", type: "debit", amount: 40, timestamp: "2026-12-10T00:00:00.000Z" },
    { _id: "plaid-next-day", type: "debit", amount: 60, timestamp: "2026-12-11T00:00:00.000Z" },
  ];
  assert.equal(currentBalance(saved, rows, now), 50000 - 2000 + 500 - 100 - 60);
});

test("everyday spending skips recurring rows and splits weekdays and weekends", () => {
  const today = "2026-12-21"; // a Monday
  const rows = [];
  for (let d = addDays(today, -90); d < today; d = addDays(d, 1)) rows.push(tx(d, "debit", "Cafe", 100));
  rows.push(tx("2026-12-01", "debit", "Rent", 22000, { _id: "rent" }));
  const model = dailySpendModel(rows, new Set(["rent"]), today);
  assert.equal(model.weekday.mean, 100);
  assert.equal(model.weekend.mean, 100);
  assert.equal(model.weekday.sd, 0);
  assert.equal(model.from, addDays(today, -90));
  assert.equal(model.to, addDays(today, -1));
});

test("the projection subtracts spending, adds recurring flows and widens the band", () => {
  const model = { weekday: { mean: 100, sd: 50 }, weekend: { mean: 100, sd: 50 } };
  const salary = { key: "credit:salary", label: "Salary", type: "credit", cadence: "monthly", amount: 1000, lastDate: "2026-12-01", ignored: false };
  const points = projectDays({ balance: 10000, series: [salary], model, today: "2026-12-29", to: "2027-01-02" });
  assert.deepEqual(points.map((p) => p.expected), [10000, 9900, 9800, 9700 + 1000, 10600]);
  assert.equal(points[0].low, points[0].high);
  assert.ok(points[4].high - points[4].expected > points[1].high - points[1].expected);
  assert.equal(Math.round((points[1].high - points[1].expected) * 100) / 100, 64); // 1.28 × 50
});

test("on the last day of the month the month end has no range", () => {
  const rows = [];
  for (let d = "2026-09-01"; d < "2026-12-31"; d = addDays(d, 1)) rows.push(tx(d, "debit", "Cafe", 50 + (d.charCodeAt(9) % 7) * 10));
  const fc = forecast({
    balance: 5000, allRows: rows, usableRows: rows, series: [], today: "2026-12-31", now: Date.parse("2026-12-31T20:00:00+05:30"),
  });
  assert.equal(fc.monthEnd.low, fc.monthEnd.expected);
  assert.equal(fc.monthEnd.high, fc.monthEnd.expected);
  assert.equal(fc.monthly.length, 6);
  assert.equal(fc.monthly[0].month, "2027-01");
});

test("the actual line undoes each later day's transactions", () => {
  const rows = [tx("2026-12-02", "credit", "Salary", 1000), tx("2026-12-03", "debit", "Rent", 400)];
  const line = actualLine(5000, rows, "2026-12-04", Date.parse("2026-12-04T20:00:00+05:30"));
  assert.deepEqual(line.map((p) => p.actual), [4400, 5400, 5000, 5000]);
});

test("an open fraud alert lowers the balance but not the everyday average", () => {
  const today = "2026-12-21";
  const rows = [];
  for (let d = addDays(today, -90); d < today; d = addDays(d, 1)) rows.push(tx(d, "debit", "Cafe", 100));
  const fraud = tx("2026-12-20", "debit", "QPAY", 40000, { isSuspicious: true });
  const usable = rows.filter((r) => !r.isSuspicious);
  const model = dailySpendModel(usable, new Set(), today);
  assert.equal(model.weekday.mean, 100);
  const balance = currentBalance({ amount: 100000, asOf: "2026-12-19T00:00:00+05:30" }, [...rows, fraud], Date.parse("2026-12-21T12:00:00+05:30"));
  assert.equal(balance, 100000 - 100 - 100 - 40000);
});

// ─── Simulator ─────────────────────────────────────────────────────────

test("EMI maths: 14% and no cost EMI, interest never negative", () => {
  assert.equal(emi(60000, 14, 12), 5387);
  assert.equal(scenarioCost(validateScenario({ price: 60000, mode: "emi", tenureMonths: 12, annualRate: 14 })).totalInterest, 4644);
  const free = scenarioCost(validateScenario({ price: 60000, mode: "emi", tenureMonths: 12 }));
  assert.equal(free.emi, 5000);
  assert.equal(free.totalInterest, 0);
  const small = scenarioCost(validateScenario({ price: 10000, mode: "emi", tenureMonths: 3 }));
  assert.equal(small.emi, 3333);
  assert.equal(small.totalInterest, 0);
  const withFees = scenarioCost(validateScenario({ price: 60000, mode: "emi", tenureMonths: 12, downPayment: 12000, processingFee: 500 }));
  assert.equal(withFees.emi, 4000);
  assert.equal(withFees.totalCost, 4000 * 12 + 12000 + 500);
});

test("instalments fall on today's day of month, clamped, starting next month", () => {
  const s = validateScenario({ price: 30000, mode: "emi", tenureMonths: 3, downPayment: 3000 });
  const flows = scenarioFlows(s, "2027-01-31");
  assert.deepEqual(flows.map((f) => f.date), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.deepEqual(flows.map((f) => f.amount), [-3000, -9000, -9000, -9000]);
});

test("invalid scenarios name the field", () => {
  const field = (input) => {
    try {
      validateScenario(input);
    } catch (e) {
      assert.ok(e instanceof ScenarioError);
      return e.field;
    }
    return null;
  };
  assert.equal(field({ price: 0, mode: "one_time" }), "price");
  assert.equal(field({ price: 100, mode: "card" }), "mode");
  assert.equal(field({ price: 100, mode: "emi" }), "tenureMonths");
  assert.equal(field({ price: 100, mode: "emi", tenureMonths: 7 }), "tenureMonths");
  assert.equal(field({ price: 100, mode: "emi", tenureMonths: 3, annualRate: 40 }), "annualRate");
  assert.equal(field({ price: 100, mode: "emi", tenureMonths: 3, downPayment: 100 }), "downPayment");
  assert.equal(field({ price: 100, mode: "emi", tenureMonths: 3, processingFee: 101 }), "processingFee");
  assert.equal(field({ price: 100, mode: "one_time" }), null);
});

test("verdicts: green above the buffer, amber below it, red below zero", () => {
  assert.equal(verdictFor(30000, 25000), "green");
  assert.equal(verdictFor(10000, 25000), "amber");
  assert.equal(verdictFor(-1, 25000), "red");
  assert.equal(verdictFor(0, 0), "green");
});

test("a purchase lowers the lowest point and can turn the verdict", () => {
  const model = { weekday: { mean: 0, sd: 0 }, weekend: { mean: 0, sd: 0 } };
  const base = { balance: 50000, model, series: [], buffer: 20000, monthlyIncome: 50000, today: "2026-12-21" };
  const result = simulate(base, [
    validateScenario({ price: 20000, mode: "one_time" }),
    validateScenario({ price: 60000, mode: "emi", tenureMonths: 12 }),
  ]);
  assert.equal(result.baseline.verdict, "green");
  assert.equal(result.scenarios[0].verdict, "green"); // 30,000 left
  assert.equal(result.scenarios[1].verdict, "red"); // 12 × 5,000 out of 50,000
  assert.equal(result.scenarios[1].emiToIncome, 10);
  assert.equal(result.scenarios[1].horizonEnd, "2027-12-31");
  assert.equal(result.scenarios[1].monthly.length, 12);
});
