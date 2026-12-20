import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { runAction } from "../services/actions/ledger.js";
import { ActionError } from "../services/actions/errors.js";
import { budgetStatus, currentMonth, goalStatus } from "../services/actions/status.js";
import { debitCategories } from "../utils/transactionStats.js";

/**
 * Budgets & Goals page. Every change goes through runAction (the same
 * validation and executors as an approved chat card) and is logged in
 * agent_actions with origin manual. Lists are small (budgets are bounded by
 * the category count, goals capped at 20), so they are not paginated.
 */

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Each budget as GET /api/budgets lists it (without the stats rows).
const budgetView = ({ rows, count, ...b }) => b; // eslint-disable-line no-unused-vars

const fail = (res, err, what) => {
  if (err instanceof ActionError) return res.status(err.status).json({ error: err.message });
  console.error(`Error ${what}:`, err);
  res.status(500).json({ error: `Couldn't ${what}. Please try again.` });
};

const notFound = (res, what) => res.status(404).json({ error: `${what} not found` });

// ─── Budgets ────────────────────────────────────────────────────────────

export const budgetRouter = express.Router();
budgetRouter.use(protect);

// GET /api/budgets?month=YYYY-MM (default the current IST month)
budgetRouter.get("/", async (req, res) => {
  const month = req.query.month ?? currentMonth();
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: "month must look like 2026-12" });
  }
  try {
    const [status, categories] = await Promise.all([budgetStatus(req.user.id, month), debitCategories(req.user.id)]);
    res.json({ month, categories, budgets: status.budgets.map(budgetView) });
  } catch (err) {
    fail(res, err, "load your budgets");
  }
});

// PUT /api/budgets { category: string | null, amount } — creates or changes one
budgetRouter.put("/", async (req, res) => {
  const { category = null, amount } = req.body ?? {};
  try {
    const { budgetId } = await runAction(req.user.id, { type: "budget_set", rawArgs: { category, amount } });
    const { budgets } = await budgetStatus(req.user.id);
    const saved = budgets.find((b) => b._id === budgetId);
    res.json(saved ? budgetView(saved) : null);
  } catch (err) {
    fail(res, err, "save the budget");
  }
});

budgetRouter.delete("/:id", async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return notFound(res, "Budget");
  try {
    await runAction(req.user.id, { type: "budget_delete", rawArgs: { budget_id: req.params.id } });
    res.json({ deleted: true });
  } catch (err) {
    fail(res, err, "delete the budget");
  }
});

// ─── Goals ──────────────────────────────────────────────────────────────

export const goalRouter = express.Router();
goalRouter.use(protect);

const findGoalView = async (userId, id) => (await goalStatus(userId)).find((g) => g._id === id) ?? null;

goalRouter.get("/", async (req, res) => {
  try {
    res.json({ goals: await goalStatus(req.user.id) });
  } catch (err) {
    fail(res, err, "load your goals");
  }
});

// POST /api/goals { name, targetAmount, deadline }
goalRouter.post("/", async (req, res) => {
  const { name, targetAmount, deadline } = req.body ?? {};
  try {
    const { goalId } = await runAction(req.user.id, {
      type: "goal_create",
      rawArgs: { name, target_amount: targetAmount, deadline },
    });
    res.status(201).json(await findGoalView(req.user.id, goalId));
  } catch (err) {
    fail(res, err, "create the goal");
  }
});

// PATCH /api/goals/:id { name?, targetAmount?, deadline? }
goalRouter.patch("/:id", async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return notFound(res, "Goal");
  const { name, targetAmount, deadline } = req.body ?? {};
  try {
    await runAction(req.user.id, {
      type: "goal_update",
      rawArgs: { goal_id: req.params.id, new_name: name, target_amount: targetAmount, deadline },
    });
    res.json(await findGoalView(req.user.id, req.params.id));
  } catch (err) {
    fail(res, err, "change the goal");
  }
});

goalRouter.delete("/:id", async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return notFound(res, "Goal");
  try {
    await runAction(req.user.id, { type: "goal_delete", rawArgs: { goal_id: req.params.id } });
    res.json({ deleted: true });
  } catch (err) {
    fail(res, err, "delete the goal");
  }
});

// POST /api/goals/:id/contributions { amount (negative withdraws), note? }
goalRouter.post("/:id/contributions", async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return notFound(res, "Goal");
  const { amount, note } = req.body ?? {};
  try {
    await runAction(req.user.id, { type: "goal_contribute", rawArgs: { goal_id: req.params.id, amount, note } });
    res.json(await findGoalView(req.user.id, req.params.id));
  } catch (err) {
    fail(res, err, "save the money");
  }
});
