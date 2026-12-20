import {
  findConversationById,
  createConversation,
  addMessage,
} from "../models/Conversations.js";
import { expireActions, linkActionsToMessage } from "../models/AgentActions.js";
import { runChat } from "../services/chatAgent.js";
import { buildHistory } from "../services/actions/history.js";
import { createTurnProposals, dbProposalStore } from "../services/actions/ledger.js";
import { isSupportedLanguage } from "../services/sarvam.js";

// SSE event order (frontend app/(root)/ai-assistant/page.tsx relies on it):
//   {conversationId} → {status}* → {token}* with {action}* as each card is stored
//   → {evidence} → {done} → {saved, messageId};  {error} on failure.
//   {evidence} is skipped in rag mode. {action} repeats with the same _id when a card is merged.
export const send = (res, payload) => {
  if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(payload)}\n\n`);
};

const UNSAVED = "The reply was not saved.";

export const chatWithAI = async (req, res) => {
  // Only the verified JWT decides whose data the tools can read.
  const userId = req.user?.id;
  const { message, conversationId } = req.body;
  // Optional reply language from voice input (e.g. "ta-IN"); anything unknown is ignored.
  const language = isSupportedLanguage(req.body.language) ? req.body.language : undefined;

  if (!userId || !message) {
    return res.status(400).json({ error: "User ID and message are required" });
  }

  // ───────── SSE HEADERS ─────────
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  let turn = null; // this turn's approval cards
  let linked = false;

  try {
    let conversation;

    // ───────── LOAD OR CREATE CONVERSATION ─────────
    if (conversationId) {
      conversation = await findConversationById(conversationId, userId);
      if (!conversation) {
        send(res, { error: "Conversation not found" });
        return res.end();
      }
    } else {
      conversation = await createConversation(userId, message.substring(0, 25));
    }

    // Recent history BEFORE the current message is persisted (oldest first),
    // with a line per card so the model knows what was approved or rejected.
    const recentHistory = buildHistory(conversation.messages, 6);

    // Persist the user's message now (separate row in `messages`, not an
    // array mutation — the DB trigger bumps conversations.updated_at).
    await addMessage(conversation._id, { role: "user", content: message });

    send(res, { conversationId: conversation._id });

    // Cards the model proposes are stored as pending rows and streamed as {action}.
    turn = createTurnProposals(
      dbProposalStore({
        userId,
        conversationId: conversation._id,
        language,
        onAction: (action) => send(res, { action }),
      })
    );

    // ───────── TOOLS / RAG + STREAMED ANSWER ─────────
    const { reply, evidence } = await runChat({
      userId,
      message,
      history: recentHistory,
      language,
      mode: process.env.CHAT_MODE === "rag" ? "rag" : "tools",
      onToken: (token) => send(res, { token }),
      onStatus: (status) => send(res, { status }),
      proposeAction: ({ type, rawArgs }) => turn.propose(userId, type, rawArgs),
    });

    if (evidence) send(res, { evidence });
    send(res, { done: true });

    // Save assistant message after streaming completes — another row,
    // not a re-write of the whole conversation.
    const saved = await addMessage(conversation._id, { role: "assistant", content: reply, evidence });
    await linkActionsToMessage(userId, turn.ids(), saved._id);
    linked = true;

    send(res, { saved: true, messageId: saved._id });
  } catch (error) {
    console.error("Error in chatWithAI:", error);
    // Cards of a reply that was not saved can never be shown again: close them.
    if (turn && !linked) {
      await expireActions(userId, turn.ids(), UNSAVED).catch((e) => console.error("Couldn't expire unsaved cards:", e));
    }
    send(res, { error: "Failed to process chat message" });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
};
