import fs from "node:fs";
import readline from "node:readline";
import { generateDemoTransactions, DEMO_PERSONAS } from "../services/demoData.js";
import { detectFraud, LEARNING_DEBITS, MIN_DEBITS, THRESHOLD } from "../services/fraud/detector.js";
import { FEATURES, buildFeatures } from "../services/fraud/features.js";
import { fitIsolationForest, makeRng } from "../services/fraud/isolationForest.js";

/**
 * Precision and recall of the fraud detector, against the rule it replaced and
 * against itself with one signal removed. No database, no LLM.
 *
 *   node src/scripts/evalFraud.js                        demo data only
 *   node src/scripts/evalFraud.js --sparkov <csv>        plus the Sparkov dataset
 *   node src/scripts/evalFraud.js --export <json>        feature vectors for compare_sklearn.py
 *
 * Writes eval/fraud-results.md. Thresholds are always chosen on one set of
 * accounts and reported on others. Runs are repeatable.
 */

const argOf = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const DEMO_NOW = new Date("2026-12-01T12:00:00Z");
const TUNE_SEEDS = range(1, 20);
const TEST_SEEDS = range(201, 250); // 101-150 were looked at while designing the features
const SPARKOV_CARDS = 200; // half to choose the threshold, half to test

// ─── The rule this feature replaced (4× category median or over ₹2,00,000) ───

const median = (nums) => {
  const s = [...nums].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const oldRule = (debits) => {
  const medians = new Map(
    [...Map.groupBy(debits, (t) => t.category)].map(([k, txs]) => [k, txs.length >= 4 ? median(txs.map((t) => t.amount)) : null])
  );
  return new Set(debits.filter((t) => {
    const m = medians.get(t.category);
    return t.amount > 200000 || (m != null && t.amount > m * 4);
  }));
};

// ─── Scoring ────────────────────────────────────────────────────────────

// Threshold 0 keeps every score; a row without a reason can never be an alert,
// so it ranks last. Returns [{ score, fraud, type }] for the rows the model scores.
const scoreAccounts = (accounts, options) =>
  accounts.flatMap((txs) =>
    detectFraud(txs, { ...options, threshold: 0 })
      .filter((r) => r.score !== null)
      .map((r) => ({ score: r.flagged ? r.score : 0, fraud: r.tx.isFraud, type: r.tx.fraudType }))
  );

// Judged on the same rows as the model.
const ruleRows = (accounts, options) =>
  accounts.flatMap((txs) => {
    const hits = oldRule(txs.filter((t) => t.type === "debit"));
    return detectFraud(txs, { ...options, threshold: 2 })
      .filter((r) => r.score !== null)
      .map((r) => ({ score: hits.has(r.tx) ? 1 : 0, fraud: r.tx.isFraud, type: r.tx.fraudType }));
  });

const metrics = (rows, threshold) => {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const { score, fraud } of rows) {
    if (score >= threshold) fraud ? tp++ : fp++;
    else fraud ? fn++ : tn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  return { tp, fp, fn, tn, precision, recall, f1: tp ? (2 * precision * recall) / (precision + recall) : 0 };
};

const averagePrecision = (rows) => {
  const total = rows.filter((r) => r.fraud).length;
  const groups = [...Map.groupBy(rows, (r) => r.score)].sort((a, b) => b[0] - a[0]);
  let seen = 0, tp = 0, ap = 0;
  for (const [, group] of groups) { // equal scores count as one step
    const hits = group.filter((r) => r.fraud).length;
    seen += group.length;
    tp += hits;
    ap += (hits / total) * (tp / seen);
  }
  return ap;
};

const bestThreshold = (rows) => {
  let best = { f1: -1 };
  for (let t = 0.4; t <= 0.9; t += 0.005) {
    const { f1 } = metrics(rows, t);
    if (f1 > best.f1) best = { f1, threshold: Math.round(t * 1000) / 1000 };
  }
  return best.threshold;
};

// ─── Report ─────────────────────────────────────────────────────────────

const pct = (n) => `${(n * 100).toFixed(1)}%`;
const HEADER = "| Detector | Threshold | Precision | Recall | F1 | PR-AUC | Caught | Missed | False alarms |\n|---|---|---|---|---|---|---|---|---|";
const line = (name, threshold, m, ap) =>
  `| ${name} | ${threshold ?? "n/a"} | ${pct(m.precision)} | ${pct(m.recall)} | ${m.f1.toFixed(3)} | ${ap?.toFixed(3) ?? "n/a"} | ${m.tp} | ${m.fn} | ${m.fp} |`;

const ABLATIONS = FEATURES.map((f) => ({ name: `without ${f.replace("_", " ")}`, without: [f] }));

// Every variant gets its own best threshold on the tuning accounts, so the
// comparison is about the signals and not about a threshold made for another model.
const compare = (tune, test, options = {}) => {
  const rule = ruleRows(test, options);
  const out = [line("Old rule (4× median)", null, metrics(rule, 1))];
  let full;
  for (const { name, without } of [{ name: "**Isolation Forest, all signals**", without: [] }, ...ABLATIONS]) {
    const threshold = bestThreshold(scoreAccounts(tune, { ...options, without }));
    const rows = scoreAccounts(test, { ...options, without });
    full ??= { rows, threshold };
    out.push(line(name, threshold, metrics(rows, threshold), averagePrecision(rows)));
  }
  return { table: [HEADER, ...out].join("\n"), rule, ...full };
};

const describe = (rows) => {
  const fraud = rows.filter((r) => r.fraud).length;
  return `${rows.length.toLocaleString("en-IN")} scored debits, ${fraud} of them fraud (${pct(fraud / rows.length)})`;
};

const demoSection = () => {
  const accounts = (seeds) =>
    seeds.flatMap((seed) => DEMO_PERSONAS.map((persona) => generateDemoTransactions({ persona, seed, now: DEMO_NOW })));
  const test = accounts(TEST_SEEDS);
  const { table, rule, rows, threshold } = compare(accounts(TUNE_SEEDS), test);

  const types = [...new Set(rows.filter((r) => r.fraud).map((r) => r.type))].sort();
  const recallOf = (list, t, type) => {
    const own = list.filter((r) => r.type === type);
    return pct(own.filter((r) => r.score >= t).length / own.length);
  };
  const byType = types.map((t) =>
    `| ${t.replace("_", " ")} | ${rows.filter((r) => r.type === t).length} | ${recallOf(rule, 1, t)} | ${recallOf(rows, threshold, t)} |`);

  const byPersona = DEMO_PERSONAS.map((persona, i) => {
    const own = test.filter((_, j) => j % DEMO_PERSONAS.length === i);
    return line(persona.replace("_", " "), threshold, metrics(scoreAccounts(own), threshold), averagePrecision(scoreAccounts(own)));
  });

  if (threshold !== THRESHOLD) {
    console.warn(`The tuning seeds now prefer threshold ${threshold}; detector.js uses ${THRESHOLD}.`);
  }
  const allFraud = test.flat().filter((t) => t.isFraud).length;
  const scoredFraud = rows.filter((r) => r.fraud).length;

  return `## Demo data

Threshold chosen on seeds ${TUNE_SEEDS[0]}-${TUNE_SEEDS.at(-1)}, results from unseen seeds ${TEST_SEEDS[0]}-${TEST_SEEDS.at(-1)}, three personas each (${test.length} accounts). ${describe(rows)}.
A further ${allFraud - scoredFraud} fraud rows fall in the learning period (first ${LEARNING_DEBITS} debits) and are not scored by either detector.

${table}

### Fraud caught, by kind

| Kind | Cases | Old rule | Isolation Forest |
|---|---|---|---|
${byType.join("\n")}

### By persona (Isolation Forest)

${HEADER.replace("Detector", "Persona")}
${byPersona.join("\n")}
`;
};

// ─── Sparkov (Kaggle: kartik2112/fraud-detection) ───────────────────────

const parseCsvLine = (text) => {
  const out = [];
  let field = "";
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) {
      out.push(field);
      field = "";
    } else field += ch;
  }
  out.push(field);
  return out;
};

const loadSparkov = async (file) => {
  const lines = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  const cards = new Map();
  let col;
  for await (const text of lines) {
    if (!text) continue;
    const cells = parseCsvLine(text);
    if (!col) {
      col = Object.fromEntries(cells.map((name, i) => [name, i]));
      const missing = ["trans_date_trans_time", "cc_num", "merchant", "category", "amt", "is_fraud"].filter((c) => !(c in col));
      if (missing.length) throw new Error(`Not the Sparkov CSV, missing columns: ${missing.join(", ")}`);
      continue;
    }
    const card = cells[col.cc_num];
    if (!cards.has(card)) cards.set(card, []);
    cards.get(card).push({
      type: "debit",
      amount: Number(cells[col.amt]),
      category: cells[col.category],
      merchant: cells[col.merchant].replace(/^fraud_/, ""), // every merchant has this prefix, fraud or not
      timestamp: `${cells[col.trans_date_trans_time].replace(" ", "T")}Z`, // local wall clock, read back by hourOf
      isFraud: cells[col.is_fraud] === "1",
    });
  }
  return cards;
};

const sparkovSection = async (file) => {
  const cards = [...(await loadSparkov(file))].filter(([, txs]) => txs.length >= MIN_DEBITS).sort(([a], [b]) => (a < b ? -1 : 1));
  const rng = makeRng(42);
  const picked = cards.map(([, txs]) => ({ txs, key: rng() })).sort((a, b) => a.key - b.key).slice(0, SPARKOV_CARDS).map((c) => c.txs);
  const half = Math.floor(picked.length / 2);
  const test = picked.slice(half);
  const options = { hourOf: (ms) => new Date(ms).getUTCHours(), dateOnly: () => false };
  const { table, rows } = compare(picked.slice(0, half), test, options);

  return `## Sparkov dataset

Simulated card transactions written by others, so neither the fraud nor the normal spending was designed around this detector. ${picked.length} random cards out of ${cards.length}: ${half} to choose the threshold, ${test.length} others to test. ${describe(rows)}.

**App settings, nothing adjusted for this dataset:**

${HEADER}
${line("Isolation Forest, demo threshold", THRESHOLD, metrics(rows, THRESHOLD), averagePrecision(rows))}

**Threshold chosen on the Sparkov tuning cards:**

${table}
`;
};

const exportVectors = (file) => {
  const txs = generateDemoTransactions({ persona: "family", months: 12, seed: 101, now: DEMO_NOW });
  const vectors = buildFeatures(txs.filter((t) => t.type === "debit")).slice(LEARNING_DEBITS).map((r) => r.vector);
  const score = fitIsolationForest(vectors);
  fs.writeFileSync(file, JSON.stringify({ features: FEATURES, vectors, scores: vectors.map(score) }));
  console.log(`Wrote ${vectors.length} vectors to ${file}`);
};

const main = async () => {
  const exportFile = argOf("--export");
  if (exportFile) return exportVectors(exportFile);

  const sparkov = argOf("--sparkov");
  const sections = [demoSection()];
  if (sparkov) sections.push(await sparkovSection(sparkov));
  else sections.push("## Sparkov dataset\n\nNot run. Pass `--sparkov eval/data/fraudTrain.csv`.\n");

  const report = `# Fraud detection results

Generated by \`node src/scripts/evalFraud.js\`. Every detector is judged on the same debits. PR-AUC summarises all thresholds at once (higher is better). "Without X" rows show what each signal adds.

${sections.join("\n")}`;
  fs.writeFileSync(new URL("../../eval/fraud-results.md", import.meta.url), report);
  console.log(report);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
