import { ActionError } from "./errors.js";
import { rupees, fmtDay } from "./format.js";
import { budgetLabel, currentMonth, goalFigures, spentFor } from "./status.js";
import { debitCategories } from "../../utils/transactionStats.js";
import { istDay, todayIST } from "../../utils/toolArgs.js";
import { findBudgetByCategory, findBudgetById, setBudget, deleteBudget } from "../../models/Budgets.js";
import {
  listGoals, findGoalById, createGoal, updateGoal, deleteGoal, addContribution, ContributionError,
} from "../../models/Goals.js";
import { findTransactionById, reviewFraudAlert } from "../../models/Transactions.js";

/**
 * Every change the assistant can propose and the Budgets & Goals page can
 * make. Per type:
 *   validate(userId, rawArgs) → { params, preview }  (throws ActionError)
 *     params: the server validated shape, the only thing execute ever sees
 *     preview: what the card shows, built here, never model text
 *   execute(userId, params) → result with an `outcome` sentence. It checks
 *     again against the current state, because a card may be approved hours later.
 *   target(params): what the card changes (merge and replacement rules)
 *   describe(preview): "set Food budget ₹5,000/month", for history lines and summaries
 *
 * Adding a type: an entry here + the type in the agent_actions check
 * constraint (schema.sql) + a propose tool (utils/financeTools.js) + its card
 * layout (frontend components/assistant/ActionCard.tsx).
 */

export const MAX_GOALS = 20;
const MAX_AMOUNT = 10_000_000;
const DEADLINE_YEARS = 10;
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const AMOUNT_ERROR = "Amount must be between ₹1 and ₹1,00,00,000.";
const BUDGET_GONE = "This budget no longer exists.";
const GOAL_GONE = "This goal no longer exists.";
const TX_GONE = "That transaction no longer exists.";

// ─── Argument checks ────────────────────────────────────────────────────

const parseAmount = (value, { allowNegative = false } = {}) => {
  const n = typeof value === "string" ? Number(value.replace(/[₹,\s]/g, "")) : Number(value);
  if (value == null || value === "" || typeof value === "boolean" || !Number.isFinite(n)) throw new ActionError(AMOUNT_ERROR);
  const amount = Math.round(n * 100) / 100;
  if ((!allowNegative && amount < 0) || Math.abs(amount) < 1 || Math.abs(amount) > MAX_AMOUNT) {
    throw new ActionError(AMOUNT_ERROR);
  }
  return amount;
};

const given = (value) => value !== undefined && value !== null && value !== "";

const cleanName = (value) => {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (name.length < 1 || name.length > 60) throw new ActionError("A goal name must be 1 to 60 characters.");
  return name;
};

const addYears = (day, years) => `${Number(day.slice(0, 4)) + years}${day.slice(4)}`;

const parseDeadline = (value) => {
  const valid =
    typeof value === "string" &&
    DATE_RE.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value; // rejects 2027-02-30
  if (!valid) throw new ActionError("The deadline must be a date like 2027-06-30.");
  const today = todayIST();
  if (value <= today || value > addYears(today, DEADLINE_YEARS)) {
    throw new ActionError("The deadline must be after today and within 10 years.");
  }
  return value;
};

// Overall spending, when the model or a client spells it out instead of null.
const OVERALL_WORDS = ["overall", "overall spending", "total", "total spending", "all", "all spending"];

/** A debit category in its stored spelling, or null for overall spending. */
const resolveCategory = async (userId, value) => {
  if (value == null || (typeof value === "string" && value.trim() === "")) return null;
  if (typeof value !== "string") throw new ActionError("category must be a category name, or null for overall spending.");
  const wanted = value.trim();
  const categories = await debitCategories(userId);
  const match = categories.find((c) => c.toLowerCase() === wanted.toLowerCase());
  if (match) return match;
  if (OVERALL_WORDS.includes(wanted.toLowerCase())) return null;
  throw new ActionError(`${wanted} isn't one of your spending categories. Yours are: ${categories.join(", ") || "none yet"}.`);
};

/** By id (page, stored params) or by name, case insensitive (chat). */
const resolveGoal = async (userId, { goal_id, name }) => {
  if (given(goal_id)) {
    const goal = UUID_RE.test(String(goal_id)) ? await findGoalById(userId, goal_id) : null;
    if (!goal) throw new ActionError(GOAL_GONE, 404);
    return goal;
  }
  if (typeof name !== "string" || !name.trim()) throw new ActionError("Say which goal, by its name.");
  const goals = await listGoals(userId);
  const goal = goals.find((g) => g.name.toLowerCase() === name.trim().toLowerCase());
  if (!goal) {
    throw new ActionError(
      goals.length ? `You have no goal named ${name.trim()}. Your goals are: ${goals.map((g) => g.name).join(", ")}.` : "You have no goals yet.",
      404
    );
  }
  return goal;
};

const nameTaken = (name) => new ActionError(`A goal named ${name} already exists.`, 409);

/** Another goal (not `exceptId`) already has this name, case insensitive. */
const checkNameFree = (goals, name, exceptId = null) => {
  if (goals.some((g) => g._id !== exceptId && g.name.toLowerCase() === name.toLowerCase())) throw nameTaken(name);
};

const checkNewGoal = async (userId, name) => {
  const goals = await listGoals(userId);
  checkNameFree(goals, name);
  if (goals.length >= MAX_GOALS) throw new ActionError(`You can have at most ${MAX_GOALS} goals.`);
};

/** Renames, retargets or moves the deadline: each value checked; null when unchanged. */
const goalChanges = async (userId, goal, { name, target_amount, deadline }) => {
  const changes = {};
  if (given(name)) {
    const next = cleanName(name);
    if (next !== goal.name) {
      checkNameFree(await listGoals(userId), next, goal._id);
      changes.name = next;
    }
  }
  if (given(target_amount)) {
    const next = parseAmount(target_amount);
    if (next !== goal.targetAmount) changes.target_amount = next;
  }
  if (given(deadline)) {
    const next = parseDeadline(deadline);
    if (next !== goal.deadline) changes.deadline = next;
  }
  return changes;
};

// Fraud alerts: open = has reasons and no review yet.
const openAlert = async (userId, id) => {
  const tx = UUID_RE.test(String(id ?? "")) ? await findTransactionById(userId, id) : null;
  if (!tx) throw new ActionError(TX_GONE, 404);
  if (!tx.fraudReasons) throw new ActionError("That transaction isn't a fraud alert.");
  if (tx.fraudReview) throw new ActionError("This alert was already reviewed.", 409);
  return tx;
};

const CHANGE_LABEL = { name: "name", target_amount: "target", deadline: "deadline" };
const changeValue = (field, v) => (field === "target_amount" ? rupees(v) : field === "deadline" ? fmtDay(v) : v);

// ─── The catalogue ──────────────────────────────────────────────────────

export const ACTIONS = {
  budget_set: {
    async validate(userId, raw) {
      const category = await resolveCategory(userId, raw.category);
      const amount = parseAmount(raw.amount);
      const month = currentMonth();
      const [current, { spent }] = await Promise.all([
        findBudgetByCategory(userId, category),
        spentFor(userId, category, month),
      ]);
      return {
        params: { category, amount },
        preview: { category, label: budgetLabel(category), current: current?.amount ?? null, amount, spent, month },
      };
    },
    async execute(userId, params) {
      const category = await resolveCategory(userId, params.category);
      const amount = parseAmount(params.amount);
      const budget = await setBudget(userId, category, amount);
      return { budgetId: budget._id, outcome: `${budgetLabel(category)} budget is now ${rupees(amount)} a month.` };
    },
    target: (p) => `budget:${p.category ?? ""}`,
    describe: (pv) => `set ${pv.label} budget ${rupees(pv.amount)}/month`,
  },

  budget_delete: {
    async validate(userId, raw) {
      let budget;
      if (given(raw.budget_id)) {
        budget = UUID_RE.test(String(raw.budget_id)) ? await findBudgetById(userId, raw.budget_id) : null;
        if (!budget) throw new ActionError(BUDGET_GONE, 404);
      } else {
        const category = await resolveCategory(userId, raw.category);
        budget = await findBudgetByCategory(userId, category);
        if (!budget) throw new ActionError(`You have no ${budgetLabel(category)} budget.`, 404);
      }
      return {
        params: { budget_id: budget._id, category: budget.category },
        preview: { category: budget.category, label: budgetLabel(budget.category), amount: budget.amount },
      };
    },
    async execute(userId, params) {
      if (!(await deleteBudget(userId, params.budget_id))) throw new ActionError(BUDGET_GONE, 404);
      return { deleted: true, outcome: `Removed the ${budgetLabel(params.category)} budget.` };
    },
    target: (p) => `budget:${p.category ?? ""}`,
    describe: (pv) => `remove the ${pv.label} budget (${rupees(pv.amount)}/month)`,
  },

  goal_create: {
    async validate(userId, raw) {
      const name = cleanName(raw.name);
      const targetAmount = parseAmount(raw.target_amount);
      const deadline = parseDeadline(raw.deadline);
      await checkNewGoal(userId, name);
      const f = goalFigures({ _id: null, name, targetAmount, deadline, saved: 0 });
      return {
        params: { name, target_amount: targetAmount, deadline },
        preview: { name, targetAmount, deadline, monthsLeft: f.monthsLeft, neededPerMonth: f.neededPerMonth },
      };
    },
    async execute(userId, params) {
      const name = cleanName(params.name);
      const targetAmount = parseAmount(params.target_amount);
      const deadline = parseDeadline(params.deadline);
      await checkNewGoal(userId, name);
      try {
        const goal = await createGoal(userId, { name, targetAmount, deadline });
        return { goalId: goal._id, outcome: `Created the ${name} goal: ${rupees(targetAmount)} by ${fmtDay(deadline)}.` };
      } catch (err) {
        if (err?.code === "23505") throw nameTaken(name); // created by a parallel request
        throw err;
      }
    },
    target: (p) => `goal-new:${p.name.toLowerCase()}`,
    describe: (pv) => `create the ${pv.name} goal: ${rupees(pv.targetAmount)} by ${fmtDay(pv.deadline)}`,
  },

  goal_update: {
    // rawArgs: goal_id or name (which goal), plus any of new_name, target_amount, deadline
    async validate(userId, raw) {
      const goal = await resolveGoal(userId, raw);
      const changes = await goalChanges(userId, goal, { name: raw.new_name, target_amount: raw.target_amount, deadline: raw.deadline });
      const before = { name: goal.name, target_amount: goal.targetAmount, deadline: goal.deadline };
      const list = Object.entries(changes).map(([field, after]) => ({ field, before: before[field], after }));
      if (list.length === 0) throw new ActionError("Nothing to change: give a new name, target or deadline that differs from now.");
      return { params: { goal_id: goal._id, changes }, preview: { name: goal.name, changes: list } };
    },
    async execute(userId, params) {
      const goal = await findGoalById(userId, params.goal_id);
      if (!goal) throw new ActionError(GOAL_GONE, 404);
      const changes = await goalChanges(userId, goal, params.changes ?? {});
      try {
        const updated = await updateGoal(userId, goal._id, {
          name: changes.name,
          targetAmount: changes.target_amount,
          deadline: changes.deadline,
        });
        if (!updated) throw new ActionError(GOAL_GONE, 404);
        return {
          goalId: updated._id,
          outcome: `${updated.name} goal: ${rupees(updated.targetAmount)} by ${fmtDay(updated.deadline)}.`,
        };
      } catch (err) {
        if (err?.code === "23505") throw nameTaken(changes.name);
        throw err;
      }
    },
    target: (p) => `goal:${p.goal_id}`,
    describe: (pv) =>
      `change the ${pv.name} goal: ${pv.changes
        .map((c) => `${CHANGE_LABEL[c.field]} ${changeValue(c.field, c.before)} → ${changeValue(c.field, c.after)}`)
        .join(", ")}`,
  },

  goal_delete: {
    async validate(userId, raw) {
      const goal = await resolveGoal(userId, raw);
      return {
        params: { goal_id: goal._id, name: goal.name },
        preview: { name: goal.name, saved: goal.saved, targetAmount: goal.targetAmount },
      };
    },
    async execute(userId, params) {
      if (!(await deleteGoal(userId, params.goal_id))) throw new ActionError(GOAL_GONE, 404);
      return { deleted: true, outcome: `Deleted the ${params.name} goal.` };
    },
    target: (p) => `goal:${p.goal_id}`,
    describe: (pv) => `delete the ${pv.name} goal (${rupees(pv.saved)} saved of ${rupees(pv.targetAmount)})`,
  },

  goal_contribute: {
    // amount < 0 withdraws
    async validate(userId, raw) {
      const goal = await resolveGoal(userId, raw);
      const amount = parseAmount(raw.amount, { allowNegative: true });
      const note = typeof raw.note === "string" && raw.note.trim() ? raw.note.trim().slice(0, 200) : null;
      if (goal.saved + amount < 0) throw new ActionError(`That would take the goal below ₹0 (${rupees(goal.saved)} saved).`);
      return {
        params: { goal_id: goal._id, amount, note },
        preview: {
          name: goal.name,
          amount,
          savedBefore: goal.saved,
          savedAfter: Math.round((goal.saved + amount) * 100) / 100,
          targetAmount: goal.targetAmount,
        },
      };
    },
    async execute(userId, params) {
      const amount = parseAmount(params.amount, { allowNegative: true });
      try {
        const saved = await addContribution(userId, params.goal_id, amount, params.note ?? null);
        const goal = await findGoalById(userId, params.goal_id);
        return {
          goalId: params.goal_id,
          saved,
          outcome: `${goal?.name ?? "Goal"}: ${rupees(saved)} saved of ${rupees(goal?.targetAmount ?? 0)}.`,
        };
      } catch (err) {
        if (err instanceof ContributionError && err.code === "goal_not_found") throw new ActionError(GOAL_GONE, 404);
        if (err instanceof ContributionError) throw new ActionError(`That would take the goal below ₹0 (${rupees(err.saved)} saved).`);
        throw err;
      }
    },
    target: (p) => `goal:${p.goal_id}`,
    describe: (pv) =>
      pv.amount >= 0 ? `add ${rupees(pv.amount)} to the ${pv.name} goal` : `withdraw ${rupees(pv.amount)} from the ${pv.name} goal`,
  },

  fraud_review: {
    agentOnly: true, // the Fraud Detection page has its own route
    async validate(userId, raw) {
      const review = raw.review;
      if (review !== "confirmed" && review !== "dismissed") throw new ActionError("review must be confirmed or dismissed.");
      const tx = await openAlert(userId, raw.transaction_id);
      return {
        params: { transaction_id: tx._id, review },
        preview: {
          review,
          date: istDay(tx.timestamp),
          merchant: tx.merchant || "Unknown",
          amount: tx.amount,
          reasons: tx.fraudReasons.map((r) => r.text),
        },
      };
    },
    async execute(userId, params) {
      await openAlert(userId, params.transaction_id);
      const updated = await reviewFraudAlert(userId, params.transaction_id, params.review, { onlyOpen: true });
      if (!updated) {
        await openAlert(userId, params.transaction_id); // reviewed or removed in between: say which
        throw new ActionError(TX_GONE, 404);
      }
      return {
        transactionId: updated._id,
        review: params.review,
        outcome: params.review === "confirmed" ? "Reported as fraud." : "Alert dismissed.",
      };
    },
    target: (p) => `tx:${p.transaction_id}`,
    describe: (pv) =>
      pv.review === "confirmed"
        ? `report the ${rupees(pv.amount)} ${pv.merchant} payment on ${fmtDay(pv.date)} as fraud`
        : `dismiss the alert on the ${rupees(pv.amount)} ${pv.merchant} payment on ${fmtDay(pv.date)}`,
  },
};

export const describeAction = (type, preview) => {
  try {
    return ACTIONS[type]?.describe(preview) ?? type;
  } catch {
    return type; // an old preview shape
  }
};
