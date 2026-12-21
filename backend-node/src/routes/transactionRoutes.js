import express from "express";
import { deleteTransactionsBySource, findTransactionsByUser } from "../models/Transactions.js";
import { protect } from "../middleware/authMiddleware.js";
import { saveBalanceIfMissing } from "../models/CashFlow.js";
import { DEMO_PERSONAS, demoStartingBalance, generateDemoTransactions } from "../services/demoData.js";
import { findEvidenceTransactions } from "../services/evidence.js";
import { scoreUser } from "../services/fraud/scoreUser.js";
import { importTransactions } from "../services/importTransactions.js";
import { removeItems } from "../services/plaid.js";
import { ToolArgError } from "../utils/toolArgs.js";

const router = express.Router();

// GET /api/transactions — returns all transactions for the authenticated user
router.get("/", protect, async (req, res) => {
    try {
        const transactions = await findTransactionsByUser(req.user.id, {
            sort: "desc",
            limit: 100,
        });
        res.json(transactions);
    } catch (err) {
        console.error("Error fetching transactions:", err);
        res.status(500).json({ error: "Failed to fetch transactions" });
    }
});

// GET /api/transactions/evidence?from&to&type&... — the transactions behind a figure
// in a chat answer ("Show your work"), 20 per page
router.get("/evidence", protect, async (req, res) => {
    try {
        res.json(await findEvidenceTransactions(req.user.id, req.query));
    } catch (err) {
        if (err instanceof ToolArgError) return res.status(400).json({ error: err.message });
        console.error("Error fetching evidence transactions:", err);
        res.status(500).json({ error: "Failed to fetch transactions" });
    }
});

// POST /api/transactions/demo { persona, months } — generate + import synthetic INR data
router.post("/demo", protect, async (req, res) => {
    const { persona = "young_professional", months = 6 } = req.body ?? {};
    if (!DEMO_PERSONAS.includes(persona)) {
        return res.status(400).json({ error: `persona must be one of: ${DEMO_PERSONAS.join(", ")}` });
    }
    try {
        const txs = generateDemoTransactions({ persona, months });
        const result = await importTransactions(req.user.id, "demo", txs);
        // A starting balance for the cash flow forecast, only when none is saved.
        // Not fatal: the Cash Flow page asks for one if this fails.
        let balanceSaved = false;
        try {
            const newest = txs.reduce((max, t) => (t.timestamp > max ? t.timestamp : max), "");
            const now = new Date().toISOString();
            const asOf = newest && Date.parse(newest) > Date.parse(now) ? newest : now;
            balanceSaved = await saveBalanceIfMissing(req.user.id, demoStartingBalance(persona), asOf);
        } catch (e) {
            console.error("Saving the demo starting balance failed:", e.message);
        }
        res.json({ ...result, balanceSaved });
    } catch (err) {
        console.error("Error loading demo data:", err);
        res.status(500).json({ error: "Failed to load demo data" });
    }
});

// DELETE /api/transactions?source=demo|plaid — remove imported data from one source
router.delete("/", protect, async (req, res) => {
    const { source } = req.query;
    if (source !== "demo" && source !== "plaid") {
        return res.status(400).json({ error: "source must be 'demo' or 'plaid'" });
    }
    try {
        if (source === "plaid") await removeItems(req.user.id);
        const deleted = await deleteTransactionsBySource(req.user.id, source);
        // What is normal for the remaining rows has changed. The delete itself is done, so don't fail it.
        await scoreUser(req.user.id).catch((e) => console.error("Fraud scoring after delete failed:", e.message));
        res.json({ deleted });
    } catch (err) {
        console.error("Error deleting transactions:", err);
        res.status(500).json({ error: "Failed to delete transactions" });
    }
});

export default router;
