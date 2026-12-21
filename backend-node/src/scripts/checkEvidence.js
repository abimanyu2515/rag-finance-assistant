import "dotenv/config";
import fs from "node:fs";
import { findUserByEmail } from "../models/User.js";
import { findEvidenceTransactions } from "../services/evidence.js";
import { runTool } from "../utils/financeTools.js";
import { dateTokens, resolve } from "./evalDates.js";

/**
 * Checks "Show your work": do the transactions it shows really add up to the
 * figures the tools reported? No LLM involved.
 *
 *   node src/scripts/checkEvidence.js --email you@example.com
 *
 * Runs every tool call in eval/questions.json plus the EXTRA ones below. For
 * each figure in the evidence it loads all the transactions the way the panel
 * does and compares count and sums. Exits 1 on any mismatch. Read-only.
 */

const i = process.argv.indexOf("--email");
const email = i > -1 ? process.argv[i + 1] : undefined;
if (!email) {
  console.error("Usage: node src/scripts/checkEvidence.js --email you@example.com");
  process.exit(1);
}

// Cases the eval questions don't cover. The search needs Ollama.
const EXTRA = [
  { tool: "monthly_totals", args: { from: "{{prev_month_start}}", to: "{{last_30_start}}" } }, // cut mid-month
  { tool: "monthly_totals", args: { from: "{{year_start}}", to: "{{today}}", category: "Food" } },
  { tool: "spend_by_category", args: { from: "{{year_start}}", to: "{{today}}", type: "credit" } },
  { tool: "top_merchants", args: { from: "{{year_start}}", to: "{{today}}", limit: 20 } },
  { tool: "list_transactions", args: { min_amount: 500, max_amount: 2000, category: "food", sort: "smallest" } },
  { tool: "totals_for_range", args: { from: "2001-01-01", to: "2001-01-31" } }, // no data
  { tool: "search_transactions", args: { query: "streaming services" } },
  { tool: "budget_status", args: {} }, // each budget's spent opens its transactions (needs budgets set)
  { tool: "goal_status", args: {} }, // no figures, only a note
  // Cash flow: each regular payment opens its transactions. An explicit balance,
  // so the check never passes on an empty needs_balance result.
  { tool: "cash_flow_forecast", args: { balance: 50000 } },
  { tool: "simulate_purchase", args: { price: 60000, mode: "emi", tenure_months: 12, balance: 50000 } },
];

const loadAll = async (userId, query) => {
  const rows = [];
  for (;;) {
    // Through URLSearchParams, because the browser sends strings.
    const params = Object.fromEntries(new URLSearchParams({ ...query, offset: rows.length }));
    const page = await findEvidenceTransactions(userId, params);
    rows.push(...page.transactions);
    if (rows.length >= page.count || page.transactions.length === 0) return rows;
  }
};

const checkFigure = async (userId, figure) => {
  // No query: a totals only figure the panel can't open (cash flow everyday spending)
  if (figure.count === 0 || !figure.query) return [];
  const rows = await loadAll(userId, figure.query);
  const problems = [];
  if (new Set(rows.map((r) => r._id)).size !== rows.length) problems.push("duplicate rows across pages");
  if (rows.length !== figure.count) problems.push(`count ${rows.length}, expected ${figure.count}`);
  for (const [type, { total }] of Object.entries(figure.totals)) {
    const sum = rows.filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0);
    if (Math.abs(sum - total) > 0.01) problems.push(`${type} ${sum.toFixed(2)}, expected ${total}`);
  }
  return problems;
};

const main = async () => {
  const user = await findUserByEmail(email);
  if (!user) throw new Error(`No user with email ${email}`);

  const tokens = dateTokens();
  const { questions } = JSON.parse(fs.readFileSync(new URL("../../eval/questions.json", import.meta.url), "utf8"));
  const calls = [...questions.filter((q) => q.truth).map((q) => q.truth), ...EXTRA].map(({ tool, args }) => ({
    tool,
    args: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, resolve(v, tokens)])),
  }));
  const unique = [...new Map(calls.map((c) => [JSON.stringify(c), c])).values()];

  let figures = 0;
  let bad = 0;
  for (const { tool, args } of unique) {
    const { result, evidence } = await runTool(tool, args, user.id);
    const problems = evidence.failed ? [result.error] : [];
    let checked = 0;
    for (const section of evidence.sections) {
      for (const figure of [section, ...section.groups]) {
        checked++;
        for (const p of await checkFigure(user.id, figure)) problems.push(`${figure.label ?? "all"}: ${p}`);
      }
    }
    figures += checked;
    if (problems.length) bad++;
    console.log(`${problems.length ? "FAIL" : "ok  "} ${tool} ${JSON.stringify(args)} (${checked} figures)`);
    for (const p of problems) console.log(`       ${p}`);
  }

  console.log(`\n${unique.length - bad}/${unique.length} tool calls match their transactions (${figures} figures checked)`);
  if (bad) process.exitCode = 1;
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
