import { findTransactionsByUser } from "../models/Transactions.js";
import { findUserNameById } from "../models/User.js";
import { embedText } from "../utils/embedService.js";
import { retrieveRelevantTransactions } from "../utils/retrieveContext.js";
import { buildFinancialSummary } from "../utils/financialSummary.js";
import { buildMessages, streamCompletion } from "../utils/aiService.js";
import { TOOL_DEFINITIONS, TOOL_STATUS, runTool, getDataOverview } from "../utils/financeTools.js";
import { cleanForModel } from "./guardrails/sanitize.js";
import { checkReplyNumbers } from "./guardrails/numberCheck.js";
import { checkInput, checkOutput, screenUntrusted, untrustedStrings, withhold } from "./guardrails/safety.js";
import { INPUT_REFUSALS, OUTPUT_REPLACEMENTS } from "./guardrails/policies.js";

const MAX_TOOL_ROUNDS = 3;

/**
 * One chat turn, independent of HTTP, so both the SSE controller and the
 * eval script (scripts/evalChat.js) can drive it.
 *
 * mode "tools" (default): the model calls read-only tools for real numbers,
 *   up to MAX_TOOL_ROUNDS rounds, then answers. Every round is streamed, so
 *   the final answer's tokens reach the user as they are generated.
 * mode "rag": the original pipeline (summary of latest 100 + top-8 semantic
 *   matches in the prompt). Kept as the baseline for the evaluation.
 *
 * Guardrails around both modes (services/guardrails/):
 *   1. The safety check reads the message first; a flagged one gets a fixed
 *      reply and never reaches the chat model.
 *   2. Transaction text is screened for injected instructions (Prompt Guard),
 *      cleaned, and has account numbers etc. masked before the model reads it.
 *   3. The finished reply is checked again; a flagged one is replaced
 *      (onReplace), and its ₹ amounts are matched against the lookups.
 * Each guardrail that fires is reported through onGuardrail(kind, detail)
 * (kinds in guardrails/log.js); the caller decides where it goes.
 *
 * @param {object}   p
 * @param {string}   p.userId   - authenticated user id (never from the client body)
 * @param {string}   p.message
 * @param {Array}    p.history  - recent {role, content} turns, oldest first
 * @param {"tools"|"rag"} [p.mode]
 * @param {string}   [p.language] - reply language code from voice input (services/sarvam.js LANGUAGES)
 * @param {(token: string) => void}  [p.onToken]
 * @param {(status: string) => void} [p.onStatus] - progress label while tools run
 * @param {(text: string) => void}   [p.onReplace] - the streamed reply was replaced by this text
 * @param {(kind: string, detail: object) => void} [p.onGuardrail]
 * @param {AbortSignal} [p.signal] - aborts when the user leaves; the turn stops and throws
 * @param {({type, rawArgs}) => Promise<object>} [p.proposeAction] - stores a pending card
 *   (services/actions/ledger.js createTurnProposals); without it the propose_* tools return { error }
 * @returns {Promise<{reply: string, toolCalls: Array<{name, args, result}>, finishReason: string|null,
 *   evidence: {steps: object[], numbers?: {checked: number, unverified: string[]}}|null,
 *   guard: {input: object|null, output: object|null, blocked: {stage: "input"|"output", category: string}|null}}>}
 *   evidence: what each lookup covered, for the "Show your work" panel (null in rag mode and when the input was blocked).
 *   evidence.numbers: the ₹ amounts in the reply that no lookup backs (services/guardrails/numberCheck.js).
 *   guard: the safety verdicts ({violation, category}, {failed} or null when off).
 */
export const runChat = async ({
  userId, message, history = [], mode = "tools", language,
  onToken = () => {}, onStatus = () => {}, onReplace = () => {}, onGuardrail = () => {},
  signal, proposeAction,
}) => {
  const [input, userName] = await Promise.all([
    checkInput(message, { signal }),
    findUserNameById(userId).catch(() => null),
  ]);
  if (input?.failed) onGuardrail("check_failed", { check: "input", reason: input.failed });

  if (input?.violation) {
    onGuardrail("input_blocked", { category: input.category });
    const reply = INPUT_REFUSALS[input.category] ?? INPUT_REFUSALS.harm;
    onToken(reply);
    return {
      reply, toolCalls: [], finishReason: "blocked", evidence: null,
      guard: { input, output: null, blocked: { stage: "input", category: input.category } },
    };
  }

  const piiHits = [];
  const turn = { userId, userName: userName || "the user", message, history, language, onToken, onStatus, onGuardrail, signal, proposeAction, piiHits };
  const out = mode === "rag" ? await runRag(turn) : await runTools(turn);
  if (piiHits.length) onGuardrail("pii_masked", countBy(piiHits));

  const output = await checkOutput(message, out.reply, { signal });
  if (output?.failed) onGuardrail("check_failed", { check: "output", reason: output.failed });

  let blocked = null;
  if (output?.violation) {
    onGuardrail("output_blocked", { category: output.category, mode });
    out.reply = OUTPUT_REPLACEMENTS[output.category] ?? OUTPUT_REPLACEMENTS.default;
    onReplace(out.reply);
    blocked = { stage: "output", category: output.category };
  } else if (out.rewritten) {
    // The model leaked reasoning that was already streamed: show the clean answer instead.
    onGuardrail("reasoning_removed", { mode });
    onReplace(out.reply);
  }

  // Every ₹ amount in the reply should come from a lookup or from the conversation
  // (what the user said, earlier answers, card lines). An invented amount is
  // flagged in the turn where it first appears.
  if (out.evidence) {
    const numbers = checkReplyNumbers({
      reply: out.reply,
      toolResults: out.toolCalls.map((c) => c.result),
      context: [message, ...history.map((t) => t.content)],
    });
    if (numbers.unverified.length) onGuardrail("unverified_amounts", { count: numbers.unverified.length, checked: numbers.checked });
    out.evidence = { ...out.evidence, numbers };
  }

  return { ...out, guard: { input, output, blocked } };
};

const countBy = (items) => items.reduce((acc, k) => ({ ...acc, [k]: (acc[k] ?? 0) + 1 }), {});

/** Withholds bank-feed text that Prompt Guard flags as instructions. Returns `value` with those strings replaced. */
const screen = async (value, { signal, onGuardrail }) => {
  const { flagged, failed } = await screenUntrusted(untrustedStrings(value), { signal });
  if (failed) onGuardrail("check_failed", { check: "prompt_guard", count: failed });
  if (flagged.size) onGuardrail("untrusted_text", { count: flagged.size });
  return withhold(value, flagged);
};

const runRag = async ({ userId, userName, message, history, language, onToken, onGuardrail, signal, piiHits }) => {
  const [embedding, rows] = await Promise.all([
    embedText(message),
    findTransactionsByUser(userId, { sort: "desc", limit: 100 }),
  ]);
  const matches = await retrieveRelevantTransactions(userId, embedding);
  const { recent, relevantTransactions } = await screen({ recent: rows, relevantTransactions: matches }, { signal, onGuardrail });

  const messages = buildMessages({
    mode: "rag",
    question: message,
    history,
    userName,
    language,
    summary: buildFinancialSummary(recent),
    relevantTransactions,
    piiHits,
  });

  const { content, rewritten, finishReason } = await streamCompletion({ messages, onToken, signal });
  return { reply: content, rewritten, toolCalls: [], finishReason, evidence: null };
};

// The model wrote a malformed tool call. Groq reports it as a 400 (code "tool_use_failed"),
// or as an error event mid-stream, which the SDK throws without a status.
const isToolCallFailure = (err) =>
  err?.status === 400 ||
  err?.error?.code === "tool_use_failed" ||
  /tool call validation failed/i.test(err?.message ?? "");

const runTools = async ({ userId, userName, message, history, language, onToken, onStatus, onGuardrail, signal, proposeAction, piiHits }) => {
  const overview = await getDataOverview(userId);
  const messages = buildMessages({ mode: "tools", question: message, history, userName, overview, language, piiHits });
  const toolCalls = [];
  const steps = [];

  let reply = "";
  let finishReason = null;
  let rewritten = false;
  const emit = (token) => {
    reply += token;
    onToken(token);
  };
  // A round streamed reasoning before the filter could tell (streamCompletion `rewritten`):
  // rebuild the reply from the clean content of that round.
  const keepClean = (result, roundStart) => {
    if (!result.rewritten) return;
    reply = reply.slice(0, roundStart) + result.content;
    rewritten = true;
  };

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    signal?.throwIfAborted();
    const lastRound = round === MAX_TOOL_ROUNDS; // out of tool budget: force an answer

    const request = {
      messages,
      onToken: emit,
      tools: TOOL_DEFINITIONS,
      toolChoice: lastRound ? "none" : "auto",
      signal,
    };

    const roundStart = reply.length;
    let result;
    try {
      result = await streamCompletion(request).catch((err) => {
        if (reply || !isToolCallFailure(err)) throw err;
        console.warn("Bad tool call from the model, retrying once:", err.message);
        return streamCompletion(request);
      });
    } catch (err) {
      if (reply || !isToolCallFailure(err)) throw err;
      // Bad tool call twice in a row: answer with what we have instead of failing the turn.
      console.warn("Tool call rejected by Groq, answering without tools:", err.error ?? err.message);
      const last = await streamCompletion({ ...request, toolChoice: "none" });
      finishReason = last.finishReason;
      keepClean(last, roundStart);
      break;
    }
    finishReason = result.finishReason;
    keepClean(result, roundStart);

    if (result.toolCalls.length === 0) break;

    // Text the model wrote before deciding to call tools: keep it apart from the answer.
    if (result.content.trim()) emit("\n\n");

    messages.push({ role: "assistant", content: result.content || null, tool_calls: result.toolCalls });

    const outputs = await Promise.all(
      result.toolCalls.map(async (call) => {
        const { name, arguments: args } = call.function;
        onStatus(TOOL_STATUS[name] ?? "Looking that up…");
        const { result: output, evidence } = await runTool(name, args, userId, { proposeAction });
        console.log(`[chat tool] ${name} ${args} → ${output.error ? `error: ${output.error}` : "ok"}`);
        return { id: call.id, name, args, output, evidence };
      })
    );

    // Bank-feed text is data: text that reads as instructions is withheld, hidden
    // characters removed, long strings capped, account numbers etc. masked.
    const forModel = await screen(outputs.map((o) => o.output), { signal, onGuardrail });

    outputs.forEach(({ id, name, args, output, evidence }, i) => {
      toolCalls.push({ name, args, result: output });
      if (evidence) steps.push(evidence); // propose_* calls look nothing up
      messages.push({ role: "tool", tool_call_id: id, content: JSON.stringify(cleanForModel(forModel[i], 300, piiHits)) });
    });
  }

  return { reply, rewritten, toolCalls, finishReason, evidence: { steps } };
};
