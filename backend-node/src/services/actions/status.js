import { stats } from "../../utils/transactionStats.js";
import { todayIST, lastDayOfMonth } from "../../utils/toolArgs.js";
import { listBudgets } from "../../models/Budgets.js";
import { listGoals } from "../../models/Goals.js";

/**
 * Budget and goal figures, shared by the chat tools (budget_status,
 * goal_status), the Budgets & Goals routes, the action cards and the follow
 * up. Everything here is derived on read, never stored. Days and months are
 * India time (IST).
 */

export const BUDGET_NEAR_PCT = 80;
export const OVERALL_LABEL = "Overall spending";

const round2 = (n) => Math.round(Number(n) * 100) / 100;

export const currentMonth = () => todayIST().slice(0, 7);
export const monthRange = (month) => ({ from: `${month}-01`, to: lastDayOfMonth(month) });
export const budgetLabel = (category) => category ?? OVERALL_LABEL;

/**
 * Debits in one IST month, for one category (case insensitive) or, with
 * category null, all debits (including categories that have their own budget).
 * @returns {Promise<{spent: number, count: number, rows: object[]}>} rows as stats() returns them
 */
export const spentFor = async (userId, category, month = currentMonth()) => {
  const rows = await stats(userId, { ...monthRange(month), type: "debit", category });
  return {
    spent: round2(rows.reduce((s, r) => s + r.total, 0)),
    count: rows.reduce((s, r) => s + r.count, 0),
    rows,
  };
};

export const budgetState = (pct) => (pct >= 100 ? "over" : pct >= BUDGET_NEAR_PCT ? "near" : "under");

/** pct is not rounded (only for display). remaining is negative when over. */
export const budgetFigures = (budget, spent) => {
  const pct = (spent / budget.amount) * 100;
  return {
    _id: budget._id,
    category: budget.category,
    label: budgetLabel(budget.category),
    amount: budget.amount,
    spent,
    remaining: round2(budget.amount - spent),
    pct,
    state: budgetState(pct),
  };
};

// Overall spending first, then by category name.
const budgetOrder = (a, b) =>
  a.category == null ? -1 : b.category == null ? 1 : a.category.localeCompare(b.category);

/**
 * Every budget against one month's spending (budgets have no history, so a
 * past month is judged against today's amounts).
 * @returns {Promise<{month, from, to, budgets: Array<ReturnType<typeof budgetFigures> & {count, rows}>}>}
 */
export const budgetStatus = async (userId, month = currentMonth()) => {
  const budgets = (await listBudgets(userId)).sort(budgetOrder);
  const lines = await Promise.all(
    budgets.map(async (b) => {
      const { spent, count, rows } = await spentFor(userId, b.category, month);
      return { ...budgetFigures(b, spent), count, rows };
    })
  );
  return { month, ...monthRange(month), budgets: lines };
};

/** IST calendar months from this month to the deadline's month, inclusive; 0 once it has passed. */
export const monthsLeft = (deadline, today = todayIST()) => {
  if (deadline < today) return 0;
  const [dy, dm] = deadline.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  return (dy - ty) * 12 + (dm - tm) + 1;
};

/** @param {{_id, name, targetAmount, deadline, saved}} goal */
export const goalFigures = (goal, today = todayIST()) => {
  const { targetAmount: target, saved, deadline } = goal;
  const state = saved >= target ? "reached" : deadline < today ? "missed" : "active";
  const months = monthsLeft(deadline, today);
  return {
    _id: goal._id,
    name: goal.name,
    targetAmount: target,
    saved,
    remaining: round2(Math.max(target - saved, 0)),
    deadline,
    monthsLeft: months,
    // Whole rupees, rounded up; null once reached or missed
    neededPerMonth: state === "active" && months > 0 ? Math.ceil(Math.max(target - saved, 0) / months) : null,
    state,
  };
};

export const goalStatus = async (userId) => {
  const today = todayIST();
  return (await listGoals(userId)).map((g) => goalFigures(g, today));
};
