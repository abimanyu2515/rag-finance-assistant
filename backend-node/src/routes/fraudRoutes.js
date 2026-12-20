import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { FRAUD_STATUSES, countFraudAlerts, findFraudAlerts, reviewFraudAlert } from "../models/Transactions.js";
import { MIN_DEBITS } from "../services/fraud/detector.js";
import { scoreUser } from "../services/fraud/scoreUser.js";

const router = express.Router();
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// GET /api/fraud/alerts?status=open|confirmed|dismissed — alerts (latest 100), counts
// per status, and whether there is enough history to score at all
router.get("/alerts", protect, async (req, res) => {
  const status = req.query.status ?? "open";
  if (!FRAUD_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${FRAUD_STATUSES.join(", ")}` });
  }
  try {
    const [alerts, { debits, scored, ...counts }] = await Promise.all([
      findFraudAlerts(req.user.id, status),
      countFraudAlerts(req.user.id),
    ]);
    const state = debits < MIN_DEBITS ? "learning" : scored === 0 ? "unscanned" : "ready";
    res.json({ alerts, counts, state, debits, debitsNeeded: MIN_DEBITS });
  } catch (err) {
    console.error("Error fetching fraud alerts:", err);
    res.status(500).json({ error: "Failed to fetch fraud alerts" });
  }
});

// PATCH /api/fraud/alerts/:id { review: "confirmed" | "dismissed" | null } — null undoes a review
router.patch("/alerts/:id", protect, async (req, res) => {
  const review = req.body?.review;
  if (review !== null && review !== "confirmed" && review !== "dismissed") {
    return res.status(400).json({ error: "review must be 'confirmed', 'dismissed' or null" });
  }
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Alert not found" });
  try {
    const alert = await reviewFraudAlert(req.user.id, req.params.id, review);
    if (!alert) return res.status(404).json({ error: "Alert not found" });
    res.json(alert);
  } catch (err) {
    console.error("Error reviewing fraud alert:", err);
    res.status(500).json({ error: "Failed to save the review" });
  }
});

// POST /api/fraud/rescan — score every debit again
router.post("/rescan", protect, async (req, res) => {
  try {
    res.json({ open: (await scoreUser(req.user.id)).length });
  } catch (err) {
    console.error("Error rescanning for fraud:", err);
    res.status(500).json({ error: "Failed to scan transactions" });
  }
});

export default router;
