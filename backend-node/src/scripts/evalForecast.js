import fs from "node:fs";
import { DEMO_PERSONAS, demoStartingBalance, generateDemoTransactions } from "../services/demoData.js";
import { detectFraud } from "../services/fraud/detector.js";
import { addMonths, istDay, lastDayOfMonth, monthOf, signed } from "../services/cashflow/days.js";
import { BAND_Z, forecast } from "../services/cashflow/forecast.js";
import { FIXED_TOLERANCE, detectRecurring } from "../services/cashflow/recurring.js";

/**
 * How good the cash flow engine is (spec 0002, AC-19). No database, no LLM.
 *
 *   node src/scripts/evalForecast.js
 *
 * Per persona and seed: 9 months of demo data with `now` at a month end, fraud
 * flagged by detectFraud as the app would, then for each of the last 4 months
 * the data is cut at days 5, 15 and 25 and the month end is forecast. The
 * actual month end includes every row (fraud too). Writes
 * eval/forecast-results.md. Tune on seeds 1-5 only; 6-10 are the test.
 */

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const DEMO_NOW = new Date("2026-11-30T23:30:00+05:30"); // a month end
const MONTHS = 9;
const BACKTEST_MONTHS = 4;
const CUT_DAYS = [5, 15, 25];
const TUNE_SEEDS = range(1, 5);
const TEST_SEEDS = range(6, 10);

const endOfIstDay = (day) => Date.parse(`${day}T23:59:59.999+05:30`);
const pad = (n) => String(n).padStart(2, "0");

/** One persona and seed: detection counts and backtest rows. */
const runAccount = (persona, seed) => {
  const generated = generateDemoTransactions({ persona, months: MONTHS, seed, now: DEMO_NOW })
    .map((t, i) => ({ ...t, _id: `${persona}-${seed}-${i}` }));
  const flagged = new Set(detectFraud(generated).filter((r) => r.flagged).map((r) => r.tx._id));
  const rows = generated.map((t) => ({ ...t, isSuspicious: flagged.has(t._id) }));
  const start = demoStartingBalance(persona);
  const balanceAt = (ms) => rows.reduce((b, t) => (Date.parse(t.timestamp) <= ms ? b + signed(t) : b), start);

  const detection = { tp: 0, fp: 0, fn: 0, missed: new Map(), extra: new Map() };
  const backtest = [];
  const lastMonth = monthOf(istDay(DEMO_NOW.toISOString()));

  for (let m = BACKTEST_MONTHS - 1; m >= 0; m--) {
    const month = addMonths(lastMonth, -m);
    const monthEnd = lastDayOfMonth(month);
    const actual = balanceAt(endOfIstDay(monthEnd));

    for (const cut of CUT_DAYS) {
      const today = `${month}-${pad(cut)}`;
      const now = endOfIstDay(today);
      const allRows = rows.filter((t) => Date.parse(t.timestamp) <= now);
      const usableRows = allRows.filter((t) => !t.isSuspicious);
      const historyStart = usableRows.reduce((min, t) => {
        const d = istDay(t.timestamp);
        return !min || d < min ? d : min;
      }, null);
      const series = detectRecurring(usableRows, today);
      const fc = forecast({ balance: balanceAt(now), allRows, usableRows, series, today, now, historyStart });

      // Detection: active series against the generator's recurring labels
      const truth = new Set(usableRows.filter((t) => t.isRecurring).map((t) => t.recurringKey));
      const found = new Set(series.map((s) => s.key));
      for (const k of found) {
        if (truth.has(k)) detection.tp++;
        else { detection.fp++; detection.extra.set(k, (detection.extra.get(k) ?? 0) + 1); }
      }
      for (const k of truth) {
        if (!found.has(k)) { detection.fn++; detection.missed.set(k, (detection.missed.get(k) ?? 0) + 1); }
      }

      const { expected, low, high } = fc.monthEnd;
      // Diagnostic: the same month end without the fraud injected after the cut,
      // which the forecast is not meant to predict.
      const fraudAfterCut = rows
        .filter((t) => t.isFraud && Date.parse(t.timestamp) > now && Date.parse(t.timestamp) <= endOfIstDay(monthEnd))
        .reduce((s, t) => s + t.amount, 0);
      const clean = actual + fraudAfterCut;
      backtest.push({
        cut, expected, low, high, actual, error: expected - actual, inside: actual >= low && actual <= high,
        cleanError: expected - clean, cleanInside: clean >= low && clean <= high,
      });
    }
  }
  return { detection, backtest };
};

const summarize = (accounts) => {
  const d = { tp: 0, fp: 0, fn: 0, missed: new Map(), extra: new Map() };
  const rows = [];
  for (const a of accounts) {
    d.tp += a.detection.tp;
    d.fp += a.detection.fp;
    d.fn += a.detection.fn;
    for (const [k, n] of a.detection.missed) d.missed.set(k, (d.missed.get(k) ?? 0) + n);
    for (const [k, n] of a.detection.extra) d.extra.set(k, (d.extra.get(k) ?? 0) + n);
    rows.push(...a.backtest);
  }
  const byCut = Object.fromEntries(CUT_DAYS.map((c) => [c, backtestStats(rows.filter((r) => r.cut === c))]));
  return {
    precision: d.tp / (d.tp + d.fp || 1),
    recall: d.tp / (d.tp + d.fn || 1),
    missed: d.missed,
    extra: d.extra,
    all: backtestStats(rows),
    byCut,
  };
};

const backtestStats = (rows) => {
  const n = rows.length || 1;
  const abs = rows.map((r) => Math.abs(r.error));
  return {
    n: rows.length,
    mae: abs.reduce((s, v) => s + v, 0) / n,
    bias: rows.reduce((s, r) => s + r.error, 0) / n,
    mape: rows.reduce((s, r) => s + Math.abs(r.error) / Math.max(Math.abs(r.actual), 1), 0) / n,
    coverage: rows.filter((r) => r.inside).length / n,
    cleanBias: rows.reduce((s, r) => s + r.cleanError, 0) / n,
    cleanMae: rows.reduce((s, r) => s + Math.abs(r.cleanError), 0) / n,
    cleanCoverage: rows.filter((r) => r.cleanInside).length / n,
  };
};

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const inr = (x) => `${x < 0 ? "−" : ""}₹${Math.round(Math.abs(x)).toLocaleString("en-IN")}`;

const evaluate = (seeds) =>
  Object.fromEntries(DEMO_PERSONAS.map((persona) => [persona, summarize(seeds.map((seed) => runAccount(persona, seed)))]));

const table = (results) => {
  const lines = [
    "| Persona | Detection precision | Detection recall | Month end MAE | Bias (forecast − actual) | Error % of actual | Inside 80% band |",
    "|---|---|---|---|---|---|---|",
  ];
  for (const [persona, r] of Object.entries(results)) {
    lines.push(`| ${persona} | ${pct(r.precision)} | ${pct(r.recall)} | ${inr(r.all.mae)} | ${inr(r.all.bias)} | ${pct(r.all.mape)} | ${pct(r.all.coverage)} (${r.all.n} forecasts) |`);
  }
  return lines.join("\n");
};

const fraudTable = (results) => {
  const lines = [
    "| Persona | MAE | Bias | Inside 80% band |",
    "|---|---|---|---|",
  ];
  for (const [persona, r] of Object.entries(results)) {
    lines.push(`| ${persona} | ${inr(r.all.cleanMae)} | ${inr(r.all.cleanBias)} | ${pct(r.all.cleanCoverage)} |`);
  }
  return lines.join("\n");
};

const cutTable = (results) => {
  const lines = [
    `| Persona | ${CUT_DAYS.map((c) => `Day ${c}: MAE / band`).join(" | ")} |`,
    `|---|${CUT_DAYS.map(() => "---").join("|")}|`,
  ];
  for (const [persona, r] of Object.entries(results)) {
    lines.push(`| ${persona} | ${CUT_DAYS.map((c) => `${inr(r.byCut[c].mae)} / ${pct(r.byCut[c].coverage)}`).join(" | ")} |`);
  }
  return lines.join("\n");
};

const misses = (results) => {
  const out = [];
  for (const [persona, r] of Object.entries(results)) {
    const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `\`${k}\` (${n})`).join(", ");
    if (r.missed.size) out.push(`- ${persona}, missed: ${top(r.missed)}`);
    if (r.extra.size) out.push(`- ${persona}, found but not labelled recurring: ${top(r.extra)}`);
  }
  return out.length ? out.join("\n") : "- None.";
};

const main = () => {
  const tune = evaluate(TUNE_SEEDS);
  const test = evaluate(TEST_SEEDS);

  const report = `# Cash flow forecast: evaluation

Generated by \`node src/scripts/evalForecast.js\` (no database, no LLM). Spec 0002, AC-19.

**Method.** For each persona and seed, ${MONTHS} months of demo data end on ${istDay(DEMO_NOW.toISOString())}. \`detectFraud\` flags rows as the app would, and flagged rows are left out of detection and the spending averages (AC-20). For each of the last ${BACKTEST_MONTHS} months the data is cut at days ${CUT_DAYS.join(", ")} and the month end balance is forecast; the actual month end counts every row, fraud included. Each account starts at the demo starting balance (1.5 × monthly income), so "error %" is against a realistic balance.

**Detection** compares the active series found at each cut with the generator's \`isRecurring\` labels (series level, summed over cuts). **Band** is the share of forecasts whose actual month end fell inside the low to high range (target about 80%).

Settings: amount tolerance ${FIXED_TOLERANCE * 100}% (fixed series), band z = ${BAND_Z}.

## Test seeds ${TEST_SEEDS[0]} to ${TEST_SEEDS.at(-1)} (not used for tuning)

${table(test)}

By cut day:

${cutTable(test)}

Without the fraud injected after each cut (diagnostic: the forecast leaves flagged rows out on purpose, AC-20):

${fraudTable(test)}

## Tuning seeds ${TUNE_SEEDS[0]} to ${TUNE_SEEDS.at(-1)}

${table(tune)}

By cut day:

${cutTable(tune)}

Without the fraud injected after each cut:

${fraudTable(tune)}

## Detection mistakes (test seeds, number of cuts)

${misses(test)}

## Reading the numbers

- Bias above zero means the forecast is too high. Most of it is the fraud the demo generator injects (large night time payments of 30 to 70% of a month's income): the actual month end includes it, while the forecast leaves flagged rows out on purpose (AC-20) and cannot predict theft. The "without the fraud" tables show the bias that is left.
- What is left is small and positive: the demo data's spending grows about 3% a month, and plain averages don't follow that trend (a known tradeoff in spec 0002).
- The band is narrower than 80% even without fraud, because big one off purchases are rare and heavy tailed, so a normal band around daily averages undercounts them. AC-6 fixes z at 1.28, so the band was not widened here.
- Error % is against the actual month end balance, so it is large where that balance is small (the student persona spends nearly all of each month's money).
- Early cuts (day 5) project more days, so their error is larger than late cuts (day 25).
`;

  const file = new URL("../../eval/forecast-results.md", import.meta.url);
  fs.writeFileSync(file, report);
  console.log(report);
};

main();
