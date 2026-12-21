import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { addIgnore, removeIgnore, saveBalance } from "../models/CashFlow.js";
import { currentBalance } from "../services/cashflow/forecast.js";
import { findTransactionsSince } from "../models/Transactions.js";
import { forecastView, loadCashFlow, parseBalance, simulateLoaded } from "../services/cashflow/load.js";
import { SERIES_KEY_RE } from "../services/cashflow/recurring.js";
import { MAX_SCENARIOS, ScenarioError, validateScenario } from "../services/cashflow/simulate.js";

/**
 * Cash flow forecast and "Can I afford this?" (spec 0002). Everything is
 * worked out on request; the only writes are the saved balance and the
 * ignored recurring series. The user id always comes from the token.
 */

const router = express.Router();
router.use(protect);

const fail = (res, err, what) => {
  console.error(`Error ${what}:`, err);
  res.status(500).json({ error: `Couldn't ${what}. Please try again.` });
};

// GET /api/cashflow/forecast
router.get("/forecast", async (req, res) => {
  try {
    res.json(forecastView(await loadCashFlow(req.user.id)));
  } catch (err) {
    fail(res, err, "work out your forecast");
  }
});

// PUT /api/cashflow/balance { amount } — replaces the saved balance, as_of = now
router.put("/balance", async (req, res) => {
  const amount = parseBalance(req.body?.amount);
  if (amount == null) {
    return res.status(400).json({ error: "amount must be a number in ₹ with up to 2 decimals, at most ₹1,00,00,000 either way", field: "amount" });
  }
  try {
    const saved = await saveBalance(req.user.id, amount);
    const now = Date.now();
    const current = currentBalance(saved, await findTransactionsSince(req.user.id, saved.asOf), now);
    res.json({ amount: saved.amount, asOf: saved.asOf, current });
  } catch (err) {
    fail(res, err, "save your balance");
  }
});

// POST /api/cashflow/simulate { scenarios: [...] } (1 to 3)
router.post("/simulate", async (req, res) => {
  const input = req.body?.scenarios;
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_SCENARIOS) {
    return res.status(400).json({ error: `send 1 to ${MAX_SCENARIOS} scenarios`, field: "scenarios" });
  }
  let scenarios;
  try {
    scenarios = input.map(validateScenario);
  } catch (err) {
    if (err instanceof ScenarioError) return res.status(400).json({ error: err.message, field: err.field });
    throw err;
  }
  try {
    const data = await loadCashFlow(req.user.id);
    if (data.status !== "ok") return res.status(409).json({ error: data.status });
    res.json(simulateLoaded(data, scenarios));
  } catch (err) {
    fail(res, err, "run the simulation");
  }
});

// POST /api/cashflow/ignores { seriesKey, label } — repeat is a no op
router.post("/ignores", async (req, res) => {
  const { seriesKey, label } = req.body ?? {};
  if (typeof seriesKey !== "string" || !SERIES_KEY_RE.test(seriesKey)) {
    return res.status(400).json({ error: "seriesKey is not valid", field: "seriesKey" });
  }
  if (typeof label !== "string" || !label.trim()) {
    return res.status(400).json({ error: "label is required", field: "label" });
  }
  try {
    res.status(201).json(await addIgnore(req.user.id, seriesKey, label.trim().slice(0, 120)));
  } catch (err) {
    fail(res, err, "hide this item");
  }
});

// DELETE /api/cashflow/ignores/:key — 204 also when there was nothing to delete
router.delete("/ignores/:key", async (req, res) => {
  const key = req.params.key;
  if (!SERIES_KEY_RE.test(key)) return res.status(400).json({ error: "seriesKey is not valid", field: "seriesKey" });
  try {
    await removeIgnore(req.user.id, key);
    res.status(204).end();
  } catch (err) {
    fail(res, err, "restore this item");
  }
});

export default router;
