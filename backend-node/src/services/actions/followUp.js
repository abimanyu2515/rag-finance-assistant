import { supabase } from "../../config/supabase.js";
import { findTransactionById } from "../../models/Transactions.js";
import { languageRules, streamCompletion, LLMTimeoutError } from "../../utils/aiService.js";
import { logGuardrail } from "../guardrails/log.js";
import { describeAction } from "./catalogue.js";
import { rupees, fmtDay } from "./format.js";
import { budgetLabel, budgetStatus, goalStatus } from "./status.js";

/**
 * The short assistant message after an approved card ran: fresh figures,
 * one LLM call with no tools, in the language of the turn that proposed the
 * card. On any LLM error, a plain sentence from the same figures instead.
 */

const FOLLOW_UP_MAX_TOKENS = 150;

const stripRows = ({ rows, count, ...rest }) => rest; // eslint-disable-line no-unused-vars

/** Fresh figures for what the card changed. */
export const followUpFigures = async (userId, action) => {
  const { type, params, result } = action;
  if (type.startsWith("budget_")) {
    const { month, budgets } = await budgetStatus(userId);
    const budget = budgets.find((b) => (b.category ?? null) === (params.category ?? null));
    return { kind: "budget", month, label: budgetLabel(params.category ?? null), budget: budget ? stripRows(budget) : null };
  }
  if (type.startsWith("goal_")) {
    const goalId = params.goal_id ?? result?.goalId;
    const goal = (await goalStatus(userId)).find((g) => g._id === goalId) ?? null;
    return { kind: "goal", name: goal?.name ?? params.name ?? action.preview?.name, goal };
  }
  const tx = await findTransactionById(userId, params.transaction_id);
  return {
    kind: "fraud",
    review: params.review,
    transaction: tx && { date: action.preview.date, merchant: tx.merchant, amount: tx.amount, review: tx.fraudReview },
  };
};

const pct = (b) => Math.round(b.pct);

/** The fallback sentence, from the same figures. Always English. */
export const templateFollowUp = (action, figures) => {
  const { type, preview } = action;
  if (figures.kind === "budget") {
    const b = figures.budget;
    if (type === "budget_delete" || !b) return `Done. Removed your ${figures.label} budget.`;
    const tail = b.state === "over" ? ", so you're over it" : b.state === "near" ? ` (${pct(b)}% used)` : "";
    return `Done. ${b.label} budget is ${rupees(b.amount)}/month; ${rupees(b.spent)} spent so far this month${tail}.`;
  }
  if (figures.kind === "goal") {
    const g = figures.goal;
    if (type === "goal_delete" || !g) return `Done. Deleted the ${figures.name} goal.`;
    const pace = g.state === "reached" ? " You've reached it!" : g.neededPerMonth ? ` That's about ${rupees(g.neededPerMonth)} a month.` : "";
    return `Done. ${g.name}: ${rupees(g.saved)} saved of ${rupees(g.targetAmount)}, by ${fmtDay(g.deadline)}.${pace}`;
  }
  return preview.review === "confirmed"
    ? `Done. The ${rupees(preview.amount)} ${preview.merchant} payment is marked as fraud. Contact your bank to block the card or dispute it.`
    : `Done. Dismissed the alert on the ${rupees(preview.amount)} ${preview.merchant} payment.`;
};

// The user's message just before the reply that held the card (for its language).
const proposingUserText = async (action) => {
  let before = new Date().toISOString();
  if (action.messageId) {
    const { data } = await supabase.from("messages").select("created_at").eq("id", action.messageId).maybeSingle();
    if (data) before = data.created_at;
  }
  const { data } = await supabase
    .from("messages")
    .select("content")
    .eq("conversation_id", action.conversationId)
    .eq("role", "user")
    .lt("created_at", before)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.content ?? null;
};

const followUpPrompt = (action, figures, userText) => [
  {
    role: "system",
    content: `
The user approved a change in their finance app and it has just been made: ${describeAction(action.type, action.preview)}.
Confirm it in one or two short sentences, using only the FIGURES below. Mention how they stand now (for a budget: spent so far this month against it; for a goal: saved against the target and the monthly amount needed).
Format money as ₹ with Indian digit grouping, e.g. ₹1,25,000. No greeting, no questions, no other advice.

FIGURES
${JSON.stringify(figures)}

${languageRules(action.language)}
`.trim(),
  },
  {
    role: "user",
    content: userText && !action.language
      ? `Write the confirmation in the same language and script as my earlier message: "${userText.slice(0, 300)}"`
      : "Write the confirmation.",
  },
];

/**
 * Streams the follow up through onToken and returns its full text. Never throws
 * for an LLM failure: it falls back to templateFollowUp. onReplace(text) means
 * the streamed text held leaked reasoning: show `text` instead.
 */
export const writeFollowUp = async (userId, action, onToken = () => {}, onReplace = () => {}) => {
  let figures;
  try {
    figures = await followUpFigures(userId, action);
  } catch (err) {
    console.error("Couldn't load the follow up figures:", err);
    const text = `Done. ${action.result?.outcome ?? ""}`.trim();
    onToken(text);
    return text;
  }
  let text = "";
  const emit = (t) => {
    text += t;
    onToken(t);
  };
  try {
    const userText = action.language ? null : await proposingUserText(action);
    const result = await streamCompletion({
      messages: followUpPrompt(action, figures, userText),
      onToken: emit,
      maxTokens: FOLLOW_UP_MAX_TOKENS,
    });
    if (result.rewritten) {
      text = result.content;
      logGuardrail(userId, "reasoning_removed", { where: "follow_up" });
      if (text.trim()) onReplace(text);
    }
    if (!text.trim()) throw new Error("empty follow up");
  } catch (err) {
    if (err instanceof LLMTimeoutError) logGuardrail(userId, "llm_timeout", { where: "follow_up" });
    console.warn("Follow up LLM call failed, using the template:", err?.message ?? err);
    emit(`${text.trim() ? "\n\n" : ""}${templateFollowUp(action, figures)}`);
  }
  return text;
};
