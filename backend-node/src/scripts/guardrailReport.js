import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { supabase } from "../config/supabase.js";
import { GUARDRAIL_KINDS } from "../services/guardrails/log.js";

/**
 * How often each AI guardrail fired, from public.guardrail_events (schema.sql section 11).
 *
 *   node src/scripts/guardrailReport.js [--days 30]
 *
 * Read-only, no LLM. Writes eval/guardrail-report.md: counts per kind, the
 * categories behind refused and replaced messages, and events per day. All
 * users together; no message text is stored, so none is shown.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, "../../eval/guardrail-report.md");
const PAGE = 1000;

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const days = Number.parseInt(arg("days") ?? "30", 10);
if (!Number.isInteger(days) || days < 1) {
  console.error("Usage: node src/scripts/guardrailReport.js [--days 30]");
  process.exit(1);
}

const loadEvents = async (since) => {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("guardrail_events")
      .select("user_id, kind, detail, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`${error.message} (is section 11 of schema.sql applied?)`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
};

const tally = (items) => [...items.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
const istDay = (ts) => new Date(ts).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const main = async () => {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const events = await loadEvents(since);

  const lines = [`# Guardrail report`, ""];
  lines.push(`- Window: last ${days} days (since ${since.slice(0, 10)}) · run ${new Date().toISOString()}`);
  lines.push(`- Events: ${events.length} · users: ${new Set(events.map((e) => e.user_id).filter(Boolean)).size}`, "");

  lines.push(`## By kind`, "", `| Kind | Count | Meaning |`, `|---|---|---|`);
  const byKind = new Map(tally(events.map((e) => e.kind)));
  for (const [kind, meaning] of Object.entries(GUARDRAIL_KINDS)) {
    lines.push(`| ${kind} | ${byKind.get(kind) ?? 0} | ${meaning} |`);
  }

  const categories = (kind) => tally(events.filter((e) => e.kind === kind).map((e) => e.detail?.category ?? "unknown"));
  for (const [kind, title] of [["input_blocked", "Refused messages by category"], ["output_blocked", "Replaced replies by category"]]) {
    const rows = categories(kind);
    if (rows.length) lines.push("", `## ${title}`, "", `| Category | Count |`, `|---|---|`, ...rows.map(([c, n]) => `| ${c} | ${n} |`));
  }

  const failed = tally(events.filter((e) => e.kind === "check_failed").map((e) => `${e.detail?.check} (${e.detail?.reason ?? "error"})`));
  if (failed.length) lines.push("", `## Failed checks (the request went on without them)`, "", `| Check | Count |`, `|---|---|`, ...failed.map(([c, n]) => `| ${c} | ${n} |`));

  const limited = tally(events.filter((e) => e.kind === "rate_limited").map((e) => e.detail?.limiter ?? "unknown"));
  if (limited.length) lines.push("", `## Rate limits hit`, "", `| Limiter | Count |`, `|---|---|`, ...limited.map(([c, n]) => `| ${c} | ${n} |`));

  const perDay = tally(events.map((e) => istDay(e.created_at))).sort((a, b) => a[0].localeCompare(b[0]));
  lines.push("", `## Per day (IST)`, "", `| Day | Events |`, `|---|---|`, ...perDay.map(([d, n]) => `| ${d} | ${n} |`));

  fs.writeFileSync(OUT, lines.join("\n") + "\n");
  for (const [kind, n] of tally(events.map((e) => e.kind))) console.log(`${kind.padEnd(20)} ${n}`);
  console.log(`${events.length} events in the last ${days} days. Wrote ${OUT}`);
};

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
