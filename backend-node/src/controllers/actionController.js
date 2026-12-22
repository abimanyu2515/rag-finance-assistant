import { addMessage } from "../models/Conversations.js";
import { toClient } from "../models/AgentActions.js";
import { claimForDecision, executeClaimed, rejectClaimed } from "../services/actions/ledger.js";
import { DecisionError } from "../services/actions/errors.js";
import { writeFollowUp } from "../services/actions/followUp.js";
import { send } from "./chatController.js";

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Claim first, as plain JSON: 404 missing or not yours, 409 already decided, 410 expired.
const claim = async (req, res) => {
  if (!UUID_RE.test(req.params.id)) {
    res.status(404).json({ error: "Card not found.", action: null });
    return null;
  }
  try {
    return await claimForDecision(req.user.id, req.params.id);
  } catch (err) {
    if (err instanceof DecisionError) {
      res.status(err.status).json({ error: err.message, action: err.action });
    } else {
      console.error("Error claiming a card:", err);
      res.status(500).json({ error: "Couldn't open this card. Please try again." });
    }
    return null;
  }
};

/**
 * POST /api/actions/:id/approve
 * SSE after a successful claim: {action} (Done or Failed) → {token}* (follow up,
 * only when it ran) → {replace}? → {done} → {saved, messageId}; Failed sends {action} → {done}.
 * {replace} = the follow up's streamed text held leaked model reasoning: show this text instead.
 * The change and the saving of the follow up finish even if the browser
 * disconnects; only the writes to the closed stream are skipped.
 */
export const approveAction = async (req, res) => {
  const userId = req.user.id;
  const claimed = await claim(req, res);
  if (!claimed) return;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  try {
    const action = await executeClaimed(userId, claimed);
    send(res, { action: toClient(action) });

    if (action.status === "executed") {
      const text = await writeFollowUp(userId, action, (token) => send(res, { token }), (clean) => send(res, { replace: clean }));
      send(res, { done: true });
      const saved = await addMessage(action.conversationId, { role: "assistant", content: text });
      send(res, { saved: true, messageId: saved._id });
    } else {
      send(res, { done: true });
    }
  } catch (err) {
    console.error("Error approving a card:", err);
    send(res, { error: "Something went wrong after approving. Reload the conversation to see the card's state." });
  } finally {
    if (!res.writableEnded) res.end();
  }
};

/** POST /api/actions/:id/reject → the card, now Rejected. No data changes, no LLM call. */
export const rejectAction = async (req, res) => {
  const claimed = await claim(req, res);
  if (!claimed) return;
  try {
    res.json(toClient(await rejectClaimed(req.user.id, claimed)));
  } catch (err) {
    console.error("Error rejecting a card:", err);
    res.status(500).json({ error: "Couldn't reject the card. Please try again." });
  }
};
