import { findTransactionsByFilters } from "../models/Transactions.js";
import { listBudgets } from "../models/Budgets.js";
import { listGoals } from "../models/Goals.js";
import { embedText } from "./embedService.js";
import { retrieveRelevantTransactions } from "./retrieveContext.js";
import { stats, debitCategories } from "./transactionStats.js";
import {
  ToolArgError, parseDate, requireDate, checkRange, startOfDay, endOfDay, istDay,
  oneOf, clampInt, optNumber, optText, todayIST, lastDayOfMonth,
} from "./toolArgs.js";
import { budgetLabel, budgetStatus, currentMonth, goalStatus } from "../services/actions/status.js";
import { proposalReply } from "../services/actions/ledger.js";
import { ActionError } from "../services/actions/errors.js";
import { cash_flow_forecast, simulate_purchase } from "../services/cashflow/chatTools.js";
import { TENURES } from "../services/cashflow/simulate.js";

/**
 * Tools the chat model can call (see services/chatAgent.js). All of them read
 * only. The propose_* tools store a pending card through ctx.proposeAction
 * (services/actions/); the change runs only when the user approves it, never
 * from here.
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
// stats() wraps the transaction_stats RPC (utils/transactionStats.js).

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

// `id` and `alert` let the model propose a review of an open fraud alert.
const compactTx = (t) => ({
  id: t._id,
  date: istDay(t.timestamp),
  type: t.type,
  amount: round2(t.amount),
  merchant: t.merchant,
  category: t.category,
  suspicious: Boolean(t.isSuspicious),
  alert: t.fraudReasons ? t.fraudReview ?? "open" : null,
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
    const matches = await retrieveRelevantTransactions(userId, embedding);
    // The match RPC has no fraud columns: read them so rows carry `alert` like list_transactions.
    const full = matches.length
      ? new Map((await findTransactionsByFilters(userId, { ids: matches.map((t) => t._id), limit: matches.length })).rows.map((t) => [t._id, t]))
      : new Map();
    const rows = matches.map((t) => ({ ...full.get(t._id), ...t, fraudReasons: full.get(t._id)?.fraudReasons, fraudReview: full.get(t._id)?.fraudReview }));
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

  async budget_status(userId, args) {
    const month = args.month == null || args.month === "" ? currentMonth() : args.month;
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ToolArgError("month must look like 2026-12");
    if (month > currentMonth()) throw new ToolArgError("month can't be after the current month");

    const { from, to, budgets } = await budgetStatus(userId, month);
    if (budgets.length === 0) {
      return { result: { month, budgets: [], note: "No budgets set" }, evidence: { note: "No budgets set", sections: [] } };
    }
    const allDebits = await stats(userId, { from, to, type: "debit" });
    return {
      result: {
        month,
        budgets: budgets.map((b) => ({
          category: b.label, amount: b.amount, spent: b.spent, remaining: b.remaining, pct: round2(b.pct), state: b.state,
        })),
      },
      // One figure per budget: its spent amount opens the transactions behind it.
      evidence: {
        sections: [buildSection({
          from, to, filters: { type: "debit" }, rows: allDebits,
          groups: budgets.map((b) => ({ label: b.label, rows: b.rows, query: b.category == null ? {} : { category: b.category } })),
        })],
      },
    };
  },

  async goal_status(userId, args) {
    const name = typeof args.name === "string" && args.name.trim() ? args.name.trim() : null;
    const goals = await goalStatus(userId);
    const picked = name ? goals.filter((g) => g.name.toLowerCase() === name.toLowerCase()) : goals;
    if (name && picked.length === 0) {
      throw new ToolArgError(goals.length ? `No goal named ${name}. The goals are: ${goals.map((g) => g.name).join(", ")}` : "The user has no goals yet.");
    }
    return {
      result: {
        today: todayIST(),
        goals: picked.map((g) => ({
          name: g.name, target: g.targetAmount, saved: g.saved, remaining: g.remaining, deadline: g.deadline,
          months_left: g.monthsLeft, needed_per_month: g.neededPerMonth, state: g.state,
        })),
        ...(goals.length === 0 && { note: "No goals set" }),
      },
      evidence: {
        note: "Goal savings are the amounts added on the Budgets & Goals page or through approved cards, not bank transactions.",
        sections: [],
      },
    };
  },

  // Cash flow forecast and "Can I afford this?" (services/cashflow/chatTools.js)
  cash_flow_forecast,
  simulate_purchase,

  propose_budget: propose(
    (a) => (a.action === "delete" ? "budget_delete" : "budget_set"),
    (a) => ({ category: a.category, amount: a.amount })
  ),
  propose_goal: propose(
    (a) => ({ create: "goal_create", update: "goal_update", delete: "goal_delete" })[a.action],
    (a) => ({ name: a.name, new_name: a.new_name, target_amount: a.target_amount, deadline: a.deadline })
  ),
  propose_goal_contribution: propose(
    () => "goal_contribute",
    (a) => ({ name: a.name, amount: a.amount })
  ),
  propose_fraud_review: propose(
    () => "fraud_review",
    (a) => ({ transaction_id: a.transaction_id, review: a.review })
  ),
};

// The propose_* tools: validate and store a pending card (services/actions/ledger.js).
// The card is the only output; there is no evidence, since nothing was looked up.
function propose(typeOf, rawArgs) {
  return async (userId, args, ctx) => {
    if (!ctx?.proposeAction) throw new ToolArgError("Actions are not available here");
    const type = typeOf(args);
    if (!type) throw new ToolArgError("action must be one of the listed values");
    try {
      return { result: proposalReply(await ctx.proposeAction({ type, rawArgs: rawArgs(args) })), evidence: null };
    } catch (err) {
      if (err instanceof ActionError) throw new ToolArgError(err.message);
      throw err;
    }
  };
}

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
  fn(
    "budget_status",
    "The user's monthly budgets against what they spent: amount, spent, remaining, percent used, state (under / near / over). Use for 'how am I doing on my budget'.",
    { month: { type: "string", description: "YYYY-MM, default the current month" } }
  ),
  fn(
    "goal_status",
    "The user's savings goals: target, saved, remaining, deadline, months left, amount needed per month, state (active / reached / missed). Use for 'am I on track for my goal'.",
    { name: { type: "string", description: "Goal name, optional (default all goals)" } }
  ),
  fn(
    "cash_flow_forecast",
    "The user's projected bank balance: current balance, expected balance at the end of this month with a low to high range, the next regular bills and income, a 6 month outlook, the safety buffer and a verdict. Use for 'how much will I have at the end of the month', 'will I run short'.",
    {
      balance: { type: "number", description: "ONLY if the user stated their current bank balance in this conversation: that amount in ₹. Never a guess." },
    }
  ),
  fn(
    "simulate_purchase",
    "Tests whether the user can afford a purchase: instalment, total interest, total cost, the lowest balance it leads to and a verdict (green / amber / red) against the safety buffer. Use for 'can I afford X', 'should I buy X on EMI'. When the user compares options, call once per option.",
    {
      price: { type: "number", description: "Price in ₹" },
      mode: { type: "string", enum: ["one_time", "emi"], description: "one_time = paid in full today" },
      tenure_months: { type: "integer", enum: TENURES, description: "Required when mode is emi" },
      annual_rate: { type: "number", description: "EMI interest per year in %, 0 to 36. Leave out when not stated (assumed 0, no cost EMI)" },
      down_payment: { type: "number", description: "₹ paid today, less than the price. Leave out when not stated" },
      processing_fee: { type: "number", description: "₹ fee paid today. Leave out when not stated" },
      balance: { type: "number", description: "ONLY if the user stated their current bank balance in this conversation: that amount in ₹. Never a guess." },
    },
    ["price", "mode"]
  ),
  fn(
    "propose_budget",
    "Propose setting or removing a monthly budget. ONLY when the user asks to create, change or remove a budget. This makes a card the user must approve; nothing changes until then.",
    {
      action: { type: "string", enum: ["set", "delete"] },
      category: { type: "string", description: "Exact debit category name from DATA AVAILABLE, or \"overall\" for all spending" },
      amount: { type: "number", description: "Monthly amount in ₹ (for set)" },
    },
    ["action", "category"]
  ),
  fn(
    "propose_goal",
    "Propose creating, changing or deleting a savings goal. ONLY when the user asks for it. This makes a card the user must approve; nothing changes until then.",
    {
      action: { type: "string", enum: ["create", "update", "delete"] },
      name: { type: "string", description: "The goal's name (for update and delete, its current name)" },
      new_name: { type: "string", description: "update only: a new name" },
      target_amount: { type: "number", description: "Target in ₹ (create; update to change it)" },
      deadline: dateProp("create; update to change it. A month alone means its last day"),
    },
    ["action", "name"]
  ),
  fn(
    "propose_goal_contribution",
    "Propose adding money to a savings goal, or withdrawing it with a negative amount. ONLY when the user asks for it. Makes a card the user must approve.",
    {
      name: { type: "string", description: "The goal's name" },
      amount: { type: "number", description: "₹ to add; negative to withdraw" },
    },
    ["name", "amount"]
  ),
  fn(
    "propose_fraud_review",
    "Propose marking an open fraud alert as fraud (confirmed) or as fine (dismissed). ONLY when the user asks. Get the id from list_transactions (suspicious_only: true) rows with alert \"open\". Makes a card the user must approve.",
    {
      transaction_id: { type: "string", description: "The id of the transaction, from list_transactions" },
      review: { type: "string", enum: ["confirmed", "dismissed"], description: "confirmed = it is fraud, dismissed = it was the user" },
    },
    ["transaction_id", "review"]
  ),
];

// Budgets and goals are optional context: a missing table (migration not applied) must not break the chat.
const orNone = (promise, what) =>
  promise.catch((err) => {
    console.warn(`Couldn't load ${what} for the prompt:`, err?.message ?? err);
    return [];
  });

/**
 * What data exists for this user, for the system prompt: the months that
 * have transactions, the exact category names (so the model passes "Food",
 * not "food expenses"), the debit categories a budget can use, and the
 * names of their budgets and goals.
 * @returns {Promise<{months: string[], categories: string[], debitCategories: string[], budgets: string[], goals: string[]}>}
 */
export const getDataOverview = async (userId) => {
  const [months, categories, debit, budgets, goals] = await Promise.all([
    stats(userId, { groupBy: "month" }),
    stats(userId, { groupBy: "category" }),
    debitCategories(userId),
    orNone(listBudgets(userId), "budgets"),
    orNone(listGoals(userId), "goals"),
  ]);
  return {
    months: [...new Set(months.map((r) => r.key))].sort(),
    categories: byKey(categories).map((r) => r.key),
    debitCategories: debit,
    budgets: budgets.map((b) => budgetLabel(b.category)),
    goals: goals.map((g) => g.name),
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
  budget_status: "Checking your budgets…",
  goal_status: "Checking your goals…",
  cash_flow_forecast: "Forecasting your cash flow…",
  simulate_purchase: "Checking if you can afford it…",
  propose_budget: "Preparing the change for you to approve…",
  propose_goal: "Preparing the change for you to approve…",
  propose_goal_contribution: "Preparing the change for you to approve…",
  propose_fraud_review: "Preparing the change for you to approve…",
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
  budget_status: "Budgets",
  goal_status: "Savings goals",
  cash_flow_forecast: "Cash flow forecast",
  simulate_purchase: "Can I afford this?",
  propose_budget: "Budget change",
  propose_goal: "Goal change",
  propose_goal_contribution: "Goal money",
  propose_fraud_review: "Fraud review",
};

/**
 * Runs one tool call. Never throws: a failed call gives result { error } and
 * evidence marked `failed`.
 * @param {string} name     - tool name from the model
 * @param {string|object} rawArgs - JSON string (as Groq sends it) or object
 * @param {string} userId   - authenticated user id (server-side only)
 * @param {{proposeAction?: ({type, rawArgs}) => Promise<object>}} [ctx] - the turn's card sink;
 *   without it the propose_* tools return { error }. Read tools ignore it.
 * @returns {Promise<{result: object, evidence: object|null}>} evidence null for propose_* tools (no lookup)
 */
export const runTool = async (name, rawArgs, userId, ctx = {}) => {
  const known = Object.hasOwn(handlers, name);
  const step = { tool: name, title: known ? TOOL_TITLE[name] ?? name : "Unknown lookup" };
  const isProposal = name.startsWith("propose_");
  const fail = (error) => ({ result: { error }, evidence: isProposal ? null : { ...step, failed: true, sections: [] } });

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
    const { result, evidence } = await handlers[name](userId, args, ctx);
    return { result, evidence: evidence && { ...step, ...evidence } };
  } catch (err) {
    if (err instanceof ToolArgError) return fail(err.message);
    console.error(`Tool ${name} failed:`, err);
    return fail("The lookup failed. Answer with what you have or say the data is unavailable.");
  }
};

/** Runs one tool call and returns only what the model would see: the result, or { error }. */
export const executeTool = async (name, rawArgs, userId) => (await runTool(name, rawArgs, userId)).result;
