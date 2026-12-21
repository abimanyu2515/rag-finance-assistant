/**
 * The two read only cash flow chat tools (spec 0002, AC-16, AC-17), registered
 * in utils/financeTools.js. They go through the same loader and pure engine as
 * the Cash Flow page, so the numbers match it for the same inputs and day.
 * Handlers return { result, evidence } like every other tool.
 */
import { ToolArgError } from "../../utils/toolArgs.js";
import { loadCashFlow, parseBalance, simulateLoaded } from "./load.js";
import { EMI_INCOME_WARN, ScenarioError, validateScenario } from "./simulate.js";

const NEEDS_BALANCE = {
  needs_balance: true,
  message:
    "No bank balance is saved. Ask the user for their current bank balance (then call again with `balance`), or tell them to enter it once on the Cash Flow page.",
};

const optBalance = (value) => {
  if (value == null || value === "") return null;
  const balance = parseBalance(value);
  if (balance == null) throw new ToolArgError("balance must be a number in ₹, at most ₹1,00,00,000 either way, with up to 2 decimals");
  return balance;
};

/** Result and evidence for the two states with no forecast. */
const blocked = (data) => {
  if (data.status === "no_balance") {
    return { result: NEEDS_BALANCE, evidence: { note: "No balance saved, so nothing was forecast.", sections: [] } };
  }
  return {
    result: {
      not_enough_history: true,
      history_days: data.historyDays,
      message: "Need about 2 months of transactions to forecast. Suggest connecting a bank or loading demo data on the Transactions page.",
    },
    evidence: { note: `Only ${data.historyDays} days of transactions, so nothing was forecast.`, sections: [] },
  };
};

const balanceNote = (balance) =>
  balance.source === "stated"
    ? `Balance: ₹${balance.current.toLocaleString("en-IN")}, as you stated it in this chat (not saved).`
    : `Balance: ₹${balance.current.toLocaleString("en-IN")}, from the ₹${balance.amount.toLocaleString("en-IN")} you saved on ${balance.asOf.slice(0, 10)}, plus the transactions since.`;

/**
 * "Show your work": one figure per active, non ignored series (opens its
 * transactions) and everyday spending as a figure without a query.
 */
const cashFlowEvidence = (data) => {
  const fc = data.forecast;
  const active = data.series.filter((s) => !s.ignored);
  const sections = [];
  if (active.length) {
    const totals = {};
    for (const s of active) {
      const t = (totals[s.type] ??= { total: 0, count: 0 });
      t.total = Math.round((t.total + s.total) * 100) / 100;
      t.count += s.ids.length;
    }
    sections.push({
      label: "Regular payments",
      from: active.reduce((min, s) => (s.firstDate < min ? s.firstDate : min), active[0].firstDate),
      to: data.today,
      filters: {},
      totals,
      count: active.reduce((sum, s) => sum + s.ids.length, 0),
      query: null,
      groups: active.map((s) => ({
        label: `${s.label} (${s.cadence}, ${s.type === "credit" ? "in" : "out"})`,
        totals: { [s.type]: { total: s.total, count: s.ids.length } },
        count: s.ids.length,
        query: { ids: s.ids.slice(-50).join(","), from: s.firstDate, to: s.lastDate },
      })),
    });
  }
  sections.push({
    label: "Everyday spending",
    from: fc.model.from,
    to: fc.model.to,
    filters: { type: "debit" },
    totals: { debit: { total: fc.model.total, count: fc.model.count } },
    count: fc.model.count,
    query: null,
    groups: [],
  });
  return { note: balanceNote(data.balance), sections };
};

const rupees = (n) => Math.round(n * 100) / 100;

export async function cash_flow_forecast(userId, args) {
  const stated = optBalance(args.balance);
  const data = await loadCashFlow(userId, { balance: stated });
  if (data.status !== "ok") return blocked(data);

  const fc = data.forecast;
  const assumptions = [
    stated != null && "used the balance you gave, for this answer only",
    "the range is an 80% band from your everyday spending; regular bills add none",
    "one off income such as refunds is not forecast",
  ].filter(Boolean);

  return {
    result: {
      today: data.today,
      balance: { current: data.balance.current, source: data.balance.source },
      month_end: fc.monthEnd,
      next_recurring: fc.upcoming.slice(0, 5).map((u) => ({
        date: u.date, label: u.label, type: u.type, amount: u.amount, ...(u.late && { late: true, was_due: u.due }),
      })),
      outlook: fc.monthly,
      safety_buffer: fc.buffer,
      monthly_recurring_income: fc.monthlyIncome,
      verdict: fc.verdict,
      lowest: { date: fc.lowest.date, balance: fc.lowest.balance, in_a_bad_month: fc.lowest.lowBand },
      everyday_spending_per_day: { weekday: rupees(fc.model.weekday.mean), weekend: rupees(fc.model.weekend.mean) },
      assumptions,
    },
    evidence: cashFlowEvidence(data),
  };
}

export async function simulate_purchase(userId, args) {
  let scenario;
  try {
    scenario = validateScenario({
      price: args.price,
      mode: args.mode,
      tenureMonths: args.tenure_months,
      annualRate: args.annual_rate,
      downPayment: args.down_payment,
      processingFee: args.processing_fee,
    });
  } catch (err) {
    if (err instanceof ScenarioError) throw new ToolArgError(err.message);
    throw err;
  }
  const stated = optBalance(args.balance);
  const data = await loadCashFlow(userId, { balance: stated });
  if (data.status !== "ok") return blocked(data);

  const { baseline, buffer, monthlyIncome, scenarios: [r] } = simulateLoaded(data, [scenario]);
  const emi = scenario.mode === "emi";
  const missing = (v) => v == null || v === "";
  const assumptions = [
    stated != null && "used the balance you gave, for this answer only",
    emi && missing(args.annual_rate) && "assumed 0% interest (no cost EMI)",
    emi && missing(args.down_payment) && "assumed no down payment",
    emi && missing(args.processing_fee) && "assumed no processing fee",
  ].filter(Boolean);

  return {
    result: {
      today: data.today,
      balance: { current: data.balance.current, source: data.balance.source },
      purchase: emi
        ? { price: r.price, mode: "emi", tenure_months: r.tenureMonths, annual_rate: r.annualRate, down_payment: r.downPayment, processing_fee: r.processingFee }
        : { price: r.price, mode: "one_time" },
      ...(emi && { monthly_instalment: r.emi, total_interest: r.totalInterest }),
      total_cost: r.totalCost,
      verdict: r.verdict,
      lowest: { date: r.lowest.date, balance: r.lowest.balance, in_a_bad_month: r.lowest.lowBand },
      judged_until: r.horizonEnd,
      safety_buffer: buffer,
      verdict_without_purchase: baseline.verdict,
      ...(emi && {
        emi_to_income_pct: r.emiToIncome,
        ...(r.emiToIncome == null ? { note: "no regular income detected" } : { heavy_share: r.emiToIncome >= EMI_INCOME_WARN }),
      }),
      monthly_recurring_income: monthlyIncome,
      assumptions,
    },
    evidence: cashFlowEvidence(data),
  };
}
