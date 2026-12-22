import { describeAction } from "./catalogue.js";
import { neutralizeCardLines } from "../guardrails/sanitize.js";
import { capTurn } from "../guardrails/input.js";

/**
 * The chat history the model sees: the last `limit` saved rows, with a reply
 * and its follow up merged into one assistant turn, and one line per card
 * after the reply it belongs to. The card lines go to the model only, never
 * into the database. Card-like text a user typed, or the model wrote, is
 * neutralized first, so only these lines can claim a card's status. Each
 * saved row is capped at MAX_HISTORY_TURN_CHARS.
 */

const STATUS_TEXT = {
  pending: () => "WAITING for the user's approval",
  executed: () => "APPROVED and done",
  failed: (a) => `approved but FAILED: ${a.result?.reason ?? "unknown reason"}`,
  rejected: () => "user REJECTED it",
  expired: () => "EXPIRED without a decision",
};

export const cardLine = (action) =>
  `[Card: ${describeAction(action.type, action.preview)}, ${(STATUS_TEXT[action.status] ?? STATUS_TEXT.expired)(action)}]`;

/** @param {Array<{role, content, actions?}>} messages oldest first */
export const buildHistory = (messages, limit = 6) => {
  const turns = [];
  for (const m of messages.slice(-limit)) {
    const cards = m.role === "assistant" ? (m.actions ?? []).map(cardLine) : [];
    const text = m.content ? capTurn(neutralizeCardLines(m.content)) : "";
    const content = [text, ...cards].filter(Boolean).join("\n");
    const last = turns[turns.length - 1];
    if (last?.role === "assistant" && m.role === "assistant") last.content += `\n\n${content}`;
    else turns.push({ role: m.role, content });
  }
  return turns;
};
