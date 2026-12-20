import { supabase } from "../config/supabase.js";
import { findTransactionsByFilters } from "../models/Transactions.js";
import { embedText } from "./embedService.js";
import { retrieveRelevantTransactions } from "./retrieveContext.js";
import {
  ToolArgError, parseDate, requireDate, checkRange, startOfDay, endOfDay, istDay,
  oneOf, clampInt, optNumber, optText,
} from "./toolArgs.js";

/**
 * Read-only tools the chat model can call (see services/chatAgent.js).
 *
 * Every handler gets `userId` from the server (req.user), never from the
 * model, and every query filters by it — RLS is bypassed by the
 * service_role key, so this filter is the only thing scoping the data.
 *
 * Dates are calendar days in India time (YYYY-MM-DD), `to` is inclusive.
 * Bad arguments come back to the model as { error } so it can retry,
 * instead of failing the whole chat turn.
 *
 * Handlers return { result, evidence }: `result` goes to the model, `evidence`
 * goes to the user's "Show your work" panel (never to the model). See the
 * Evidence section below.
 */

const LIST_MAX = 50;

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const pctChange = (from, to) => (from === 0 ? null : round2(((to - from) / from) * 100));

// ─── Data access ────────────────────────────────────────────────────────

// Wraps the transaction_stats RPC (schema.sql). Rows: { group_key, type, total, txn_count }.
const stats = async (userId, { from, to, groupBy = "none", type = null, category = null, merchant = null }) => {
  const { data, error } = await supabase.rpc("transaction_stats", {
    p_user_id: userId,
    p_from: startOfDay(from),
    p_to: endOfDay(to),
    p_group_by: groupBy,
    p_type: type,
    p_category: category,
    p_merchant: merchant,
  });
  if (error?.code === "PGRST202") {
    throw new Error("transaction_stats RPC not found: run section 7b of backend-node/src/supabase/schema.sql in the Supabase SQL editor.");
  }
  if (error) throw error;
  return data.map((r) => ({ key: r.group_key, type: r.type, total: Number(r.total), count: Number(r.txn_count) }));
};

// Collapse rows to one entry per key (summing credit/debit if both present).
const byKey = (rows) => {
  const map = new Map();
  for (const r of rows) {
    const cur = map.get(r.key) ?? { total: 0, count: 0 };
    map.set(r.key, { total: cur.total + r.total, count: cur.count + r.count });
  }
  return [...map].map(([key, v]) => ({ key, total: round2(v.total), count: v.count })).sort((a, b) => b.total - a.total);
};

const totalsFromRows = (rows) => {
  const sum = (type, f) => rows.filter((r) => r.type === type).reduce((s, r) => s + r[f], 0);
  const credit = round2(sum("credit", "total"));
  const debit = round2(sum("debit", "total"));
  return {
    total_credit: credit,
    total_debit: debit,
    net: round2(credit - debit),
    credit_count: sum("credit", "count"),
    debit_count: sum("debit", "count"),
  };
};

const compactTx = (t) => ({
  date: istDay(t.timestamp),
  type: t.type,
  amount: round2(t.amount),
  merchant: t.merchant,
  category: t.category,
  suspicious: Boolean(t.isSuspicious),
  ...(t.isSuspicious && t.fraudReasons && {
    suspicious_reasons: t.fraudReasons.map((r) => r.text),
    user_confirmed_fraud: t.fraudReview === "confirmed",
  }),
});

// ─── Evidence ("Show your work") ────────────────────────────────────────
//
// evidence = { note?, sections: [{ label?, from, to, filters, totals, count,
//              readCount?, query, groups: [{ label, totals, count, query }] }] }
//
// `query` is the GET /api/transactions/evidence query (services/evidence.js)
// that returns exactly the transactions behind that figure. `count` is the
// number at answer time, so the panel can tell when the data changed since.
// Saved as JSON with the message: keep old shapes readable when changing it.

const dropEmpty = (obj) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v != null && v !== false));

// Rows from stats() → { debit?: { total, count }, credit?: { total, count } }
const typeTotals = (rows) => {
  const totals = {};
  for (const type of ["debit", "credit"]) {
    const own = rows.filter((r) => r.type === type);
    if (own.length) {
      totals[type] = { total: round2(own.reduce((s, r) => s + r.total, 0)), count: own.reduce((s, r) => s + r.count, 0) };
    }
  }
  return totals;
};

const figure = (label, rows, query) => ({
  label,
  totals: typeTotals(rows),
  count: rows.reduce((s, r) => s + r.count, 0),
  query,
});

const buildSection = ({ label, from, to, filters = {}, rows, groups = [] }) => {
  const used = dropEmpty(filters);
  const query = dropEmpty({ from, to, ...used });
  return {
    ...figure(label, rows, query),
    from,
    to,
    filters: used,
    groups: groups.map((g) => figure(g.label, g.rows, { ...query, ...g.query })),
  };
};

// One group per category / merchant, matched exactly (the merchant filter is a substring match).
const keyGroups = (rows, groupBy, keys) =>
  keys.map((key) => ({
    label: key,
    rows: rows.filter((r) => r.key === key),
    query: { group_by: groupBy, group_key: key },
  }));

const lastDayOfMonth = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

// ─── Tool handlers ──────────────────────────────────────────────────────

const handlers = {
  async totals_for_range(userId, args) {
    const from = requireDate(args.from, "from");
    const to = requireDate(args.to, "to");
    checkRange(from, to);
    const rows = await stats(userId, { from, to });
    const groups = [["Spending", "debit"], ["Income", "credit"]]
      .map(([label, type]) => ({ label, rows: rows.filter((r) => r.type === type), query: { type } }))
      .filter((g) => g.rows.length);
    return {
      result: { from, to, ...totalsFromRows(rows) },
      evidence: { sections: [buildSection({ from, to, rows, groups })] },
    };
  },

  async spend_by_category(userId, args) {
    const from = requireDate(args.from, "from");
    const to = requireDate(args.to, "to");
    checkRange(from, to);
    const type = oneOf(args.type, ["debit", "credit"], "type", "debit");
    const raw = await stats(userId, { from, to, groupBy: "category", type });
    const rows = byKey(raw);
    return {
      result: {
        from, to, type,
        total: round2(rows.reduce((s, r) => s + r.total, 0)),
        categories: rows.map((r) => ({ category: r.key, total: r.total, count: r.count })),
      },
      evidence: {
        sections: [buildSection({
          from, to, filters: { type }, rows: raw,
          groups: keyGroups(raw, "category", rows.map((r) => r.key)),
        })],
      },
    };
  },

  async top_merchants(userId, args) {
    const from = requireDate(args.from, "from");
    const to = requireDate(args.to, "to");
    checkRange(from, to);
    const type = oneOf(args.type, ["debit", "credit"], "type", "debit");
    const category = optText(args.category, "category");
    const limit = clampInt(args.limit, 1, 20, 5);
    const raw = await stats(userId, { from, to, groupBy: "merchant", type, category });
    const rows = byKey(raw);
    const top = rows.slice(0, limit);
    return {
      result: {
        from, to, type, category,
        merchants: top.map((r) => ({ merchant: r.key, total: r.total, count: r.count })),
        merchants_in_range: rows.length,
      },
      evidence: {
        ...(rows.length > top.length && { note: `Top ${top.length} of ${rows.length} merchants` }),
        sections: [buildSection({
          from, to, filters: { type, category }, rows: raw,
          groups: keyGroups(raw, "merchant", top.map((r) => r.key)),
        })],
      },
    };
  },

  async monthly_totals(userId, args) {
    const from = requireDate(args.from, "from");
    const to = requireDate(args.to, "to");
    checkRange(from, to);
    const category = optText(args.category, "category");
    const rows = await stats(userId, { from, to, groupBy: "month", category });
    const months = [...new Set(rows.map((r) => r.key))].sort();
    const groups = months.map((m) => {
      const first = `${m}-01`;
      const last = lastDayOfMonth(m);
      return {
        label: m,
        rows: rows.filter((r) => r.key === m),
        // The first and last month may be cut short by the requested range.
        query: { from: first < from ? from : first, to: last > to ? to : last },
      };
    });
    return {
      result: {
        from, to, category,
        months: months.map((m) => ({ month: m, ...totalsFromRows(rows.filter((r) => r.key === m)) })),
      },
      evidence: { sections: [buildSection({ from, to, filters: { category }, rows, groups })] },
    };
  },

  async compare_periods(userId, args) {
    const aFrom = requireDate(args.a_from, "a_from");
    const aTo = requireDate(args.a_to, "a_to");
    const bFrom = requireDate(args.b_from, "b_from");
    const bTo = requireDate(args.b_to, "b_to");
    checkRange(aFrom, aTo, "a_from", "a_to");
    checkRange(bFrom, bTo, "b_from", "b_to");
    const type = oneOf(args.type, ["debit", "credit"], "type", "debit");
    const groupBy = oneOf(args.group_by, ["none", "category"], "group_by", "none");

    const [a, b] = await Promise.all([
      stats(userId, { from: aFrom, to: aTo, groupBy, type }),
      stats(userId, { from: bFrom, to: bTo, groupBy, type }),
    ]);
    const aRows = byKey(a);
    const bRows = byKey(b);
    const aTotal = round2(aRows.reduce((s, r) => s + r.total, 0));
    const bTotal = round2(bRows.reduce((s, r) => s + r.total, 0));

    const result = {
      type,
      period_a: { from: aFrom, to: aTo, total: aTotal, count: aRows.reduce((s, r) => s + r.count, 0) },
      period_b: { from: bFrom, to: bTo, total: bTotal, count: bRows.reduce((s, r) => s + r.count, 0) },
      change_a_to_b: round2(bTotal - aTotal),
      pct_change_a_to_b: pctChange(aTotal, bTotal),
    };

    if (groupBy === "category") {
      const keys = [...new Set([...aRows, ...bRows].map((r) => r.key))];
      const get = (rows, k) => rows.find((r) => r.key === k)?.total ?? 0;
      result.by_category = keys
        .map((k) => {
          const av = get(aRows, k);
          const bv = get(bRows, k);
          return { category: k, a: av, b: bv, change: round2(bv - av), pct_change: pctChange(av, bv) };
        })
        .sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
    }

    const period = (label, from, to, raw, keys) => buildSection({
      label, from, to, filters: { type }, rows: raw,
      groups: groupBy === "category" ? keyGroups(raw, "category", keys.map((r) => r.key)) : [],
    });
    return {
      result,
      evidence: { sections: [period("Period A", aFrom, aTo, a, aRows), period("Period B", bFrom, bTo, b, bRows)] },
    };
  },

  async list_transactions(userId, args) {
    const from = parseDate(args.from, "from");
    const to = parseDate(args.to, "to");
    checkRange(from, to);
    const type = oneOf(args.type, ["debit", "credit"], "type", null);
    const category = optText(args.category, "category");
    const merchant = optText(args.merchant, "merchant");
    const minAmount = optNumber(args.min_amount, "min_amount");
    const maxAmount = optNumber(args.max_amount, "max_amount");
    const sort = oneOf(args.sort, ["newest", "oldest", "largest", "smallest"], "sort", "newest");
    const limit = clampInt(args.limit, 1, LIST_MAX, 10);

    const suspiciousOnly = args.suspicious_only === true;

    const { rows, count } = await findTransactionsByFilters(userId, {
      start: startOfDay(from), end: endOfDay(to),
      type, category, merchant, minAmount, maxAmount, suspiciousOnly, sort, limit,
    });

    const section = buildSection({
      from, to, rows: [],
      filters: { type, category, merchant, min_amount: minAmount, max_amount: maxAmount, suspicious_only: suspiciousOnly },
    });
    return {
      result: {
        sort,
        matching_count: count,
        returned: rows.length,
        transactions: rows.map(compactTx),
      },
      // Same sort as the tool, so the panel starts with the rows the model read.
      evidence: {
        sections: [{ ...section, count, readCount: rows.length, query: { ...section.query, sort } }],
      },
    };
  },

  async search_transactions(userId, args) {
    const query = optText(args.query, "query");
    if (!query) throw new ToolArgError("query is required");
    const embedding = await embedText(query);
    const rows = await retrieveRelevantTransactions(userId, embedding);
    return {
      result: {
        query,
        note: "Semantic matches only (top 8, may be incomplete). Use the other tools for totals.",
        transactions: rows.map((t) => ({ ...compactTx(t), similarity: round2(t.relevanceScore) })),
      },
      evidence: {
        note: `Closest matches by meaning for “${query}”, may be incomplete`,
        sections: [{
          ...buildSection({ from: null, to: null, rows: [] }),
          count: rows.length,
          readCount: rows.length,
          query: { ids: rows.map((t) => t._id).join(",") },
        }],
      },
    };
  },
};

// ─── Tool schemas for Groq (OpenAI function-calling format) ─────────────

const dateProp = (description) => ({ type: "string", description: `${description} (YYYY-MM-DD)` });
const fn = (name, description, properties, required = []) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } },
});

export const TOOL_DEFINITIONS = [
  fn(
    "totals_for_range",
    "Total money in (credit) and out (debit), net, and counts for a date range. Use for 'how much did I spend/earn' questions without a category.",
    { from: dateProp("First day, inclusive"), to: dateProp("Last day, inclusive") },
    ["from", "to"]
  ),
  fn(
    "spend_by_category",
    "Totals per category for a date range, largest first. Use for 'how much on food', 'where does my money go'. Pick the category from the result rather than guessing.",
    {
      from: dateProp("First day, inclusive"),
      to: dateProp("Last day, inclusive"),
      type: { type: "string", enum: ["debit", "credit"], description: "debit = spending (default), credit = income" },
    },
    ["from", "to"]
  ),
  fn(
    "top_merchants",
    "Merchants ranked by total amount for a date range, optionally within one category.",
    {
      from: dateProp("First day, inclusive"),
      to: dateProp("Last day, inclusive"),
      type: { type: "string", enum: ["debit", "credit"], description: "Default debit" },
      category: { type: "string", description: "Exact category name, optional" },
      limit: { type: "integer", description: "How many merchants, 1-20, default 5" },
    },
    ["from", "to"]
  ),
  fn(
    "monthly_totals",
    "Credit, debit and net for each calendar month in a range. Use for trends and 'which month did I spend the most'.",
    {
      from: dateProp("First day, inclusive"),
      to: dateProp("Last day, inclusive"),
      category: { type: "string", description: "Exact category name, optional" },
    },
    ["from", "to"]
  ),
  fn(
    "compare_periods",
    "Compare totals between period A and period B (e.g. last month vs this month), overall or per category. Change is B minus A.",
    {
      a_from: dateProp("Period A first day"),
      a_to: dateProp("Period A last day"),
      b_from: dateProp("Period B first day"),
      b_to: dateProp("Period B last day"),
      type: { type: "string", enum: ["debit", "credit"], description: "Default debit" },
      group_by: { type: "string", enum: ["none", "category"], description: "Default none" },
    },
    ["a_from", "a_to", "b_from", "b_to"]
  ),
  fn(
    "list_transactions",
    "List individual transactions with filters and sorting. Use for 'last N transactions', 'largest purchase', 'suspicious transactions' and why they were flagged, 'payments to X'.",
    {
      from: dateProp("First day, inclusive, optional"),
      to: dateProp("Last day, inclusive, optional"),
      type: { type: "string", enum: ["debit", "credit"] },
      category: { type: "string", description: "Exact category name" },
      merchant: { type: "string", description: "Part of the merchant name" },
      min_amount: { type: "number" },
      max_amount: { type: "number" },
      suspicious_only: { type: "boolean" },
      sort: { type: "string", enum: ["newest", "oldest", "largest", "smallest"], description: "Default newest" },
      limit: { type: "integer", description: `1-${LIST_MAX}, default 10` },
    }
  ),
  fn(
    "search_transactions",
    "Semantic search over transaction descriptions. Use only for fuzzy questions about kinds of purchases (e.g. 'streaming services', 'anything travel related'), never for totals.",
    { query: { type: "string", description: "What to look for, in English" } },
    ["query"]
  ),
];

/**
 * What data exists for this user, for the system prompt: the months that
 * have transactions and the exact category names (so the model passes
 * "Food", not "food expenses").
 * @returns {Promise<{months: string[], categories: string[]}>}
 */
export const getDataOverview = async (userId) => {
  const [months, categories] = await Promise.all([
    stats(userId, { groupBy: "month" }),
    stats(userId, { groupBy: "category" }),
  ]);
  return {
    months: [...new Set(months.map((r) => r.key))].sort(),
    categories: byKey(categories).map((r) => r.key),
  };
};

// Short progress labels for the chat UI ({status} SSE event).
export const TOOL_STATUS = {
  totals_for_range: "Adding up your totals…",
  spend_by_category: "Checking spending by category…",
  top_merchants: "Ranking your merchants…",
  monthly_totals: "Looking at month by month totals…",
  compare_periods: "Comparing the two periods…",
  list_transactions: "Finding the matching transactions…",
  search_transactions: "Searching your transactions…",
};

// Names shown in the "Show your work" panel.
const TOOL_TITLE = {
  totals_for_range: "Totals",
  spend_by_category: "Totals by category",
  top_merchants: "Top merchants",
  monthly_totals: "Month by month totals",
  compare_periods: "Period comparison",
  list_transactions: "Transaction list",
  search_transactions: "Search by meaning",
};

/**
 * Runs one tool call. Never throws: a failed call gives result { error } and
 * evidence marked `failed`.
 * @param {string} name     - tool name from the model
 * @param {string|object} rawArgs - JSON string (as Groq sends it) or object
 * @param {string} userId   - authenticated user id (server-side only)
 * @returns {Promise<{result: object, evidence: object}>}
 */
export const runTool = async (name, rawArgs, userId) => {
  const known = Object.hasOwn(handlers, name);
  const step = { tool: name, title: known ? TOOL_TITLE[name] ?? name : "Unknown lookup" };
  const fail = (error) => ({ result: { error }, evidence: { ...step, failed: true, sections: [] } });

  if (!known) return fail(`Unknown tool "${name}"`);
  if (!userId) return fail("No user");

  let args;
  try {
    args = typeof rawArgs === "string" ? JSON.parse(rawArgs || "{}") : rawArgs ?? {};
    if (args === null || typeof args !== "object" || Array.isArray(args)) throw new Error();
  } catch {
    return fail("Arguments must be a JSON object");
  }

  try {
    const { result, evidence } = await handlers[name](userId, args);
    return { result, evidence: { ...step, ...evidence } };
  } catch (err) {
    if (err instanceof ToolArgError) return fail(err.message);
    console.error(`Tool ${name} failed:`, err);
    return fail("The lookup failed. Answer with what you have or say the data is unavailable.");
  }
};

/** Runs one tool call and returns only what the model would see: the result, or { error }. */
export const executeTool = async (name, rawArgs, userId) => (await runTool(name, rawArgs, userId)).result;
