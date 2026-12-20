import { findTransactionsByUser } from "../models/Transactions.js";
import { findUserNameById } from "../models/User.js";
import { embedText } from "../utils/embedService.js";
import { retrieveRelevantTransactions } from "../utils/retrieveContext.js";
import { buildFinancialSummary } from "../utils/financialSummary.js";
import { buildMessages, streamCompletion } from "../utils/aiService.js";
import { TOOL_DEFINITIONS, TOOL_STATUS, runTool, getDataOverview } from "../utils/financeTools.js";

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
 * @param {object}   p
 * @param {string}   p.userId   - authenticated user id (never from the client body)
 * @param {string}   p.message
 * @param {Array}    p.history  - recent {role, content} turns, oldest first
 * @param {"tools"|"rag"} [p.mode]
 * @param {string}   [p.language] - reply language code from voice input (services/sarvam.js LANGUAGES)
 * @param {(token: string) => void}  [p.onToken]
 * @param {(status: string) => void} [p.onStatus] - progress label while tools run
 * @param {({type, rawArgs}) => Promise<object>} [p.proposeAction] - stores a pending card
 *   (services/actions/ledger.js createTurnProposals); without it the propose_* tools return { error }
 * @returns {Promise<{reply: string, toolCalls: Array<{name, args, result}>, finishReason: string|null, evidence: {steps: object[]}|null}>}
 *   evidence: what each lookup covered, for the "Show your work" panel (null in rag mode)
 */
export const runChat = async ({ userId, message, history = [], mode = "tools", language, onToken = () => {}, onStatus = () => {}, proposeAction }) => {
  const userName = (await findUserNameById(userId).catch(() => null)) || "the user";
  return mode === "rag"
    ? runRag({ userId, userName, message, history, language, onToken })
    : runTools({ userId, userName, message, history, language, onToken, onStatus, proposeAction });
};

const runRag = async ({ userId, userName, message, history, language, onToken }) => {
  const [embedding, recent] = await Promise.all([
    embedText(message),
    findTransactionsByUser(userId, { sort: "desc", limit: 100 }),
  ]);
  const relevantTransactions = await retrieveRelevantTransactions(userId, embedding);

  const messages = buildMessages({
    mode: "rag",
    question: message,
    history,
    userName,
    language,
    summary: buildFinancialSummary(recent),
    relevantTransactions,
  });

  const { content, finishReason } = await streamCompletion({ messages, onToken });
  return { reply: content, toolCalls: [], finishReason, evidence: null };
};

// The model wrote a malformed tool call. Groq reports it as a 400 (code "tool_use_failed"),
// or as an error event mid-stream, which the SDK throws without a status.
const isToolCallFailure = (err) =>
  err?.status === 400 ||
  err?.error?.code === "tool_use_failed" ||
  /tool call validation failed/i.test(err?.message ?? "");

const runTools = async ({ userId, userName, message, history, language, onToken, onStatus, proposeAction }) => {
  const overview = await getDataOverview(userId);
  const messages = buildMessages({ mode: "tools", question: message, history, userName, overview, language });
  const toolCalls = [];
  const steps = [];

  let reply = "";
  let finishReason = null;
  const emit = (token) => {
    reply += token;
    onToken(token);
  };

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const lastRound = round === MAX_TOOL_ROUNDS; // out of tool budget: force an answer

    const request = {
      messages,
      onToken: emit,
      tools: TOOL_DEFINITIONS,
      toolChoice: lastRound ? "none" : "auto",
    };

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
      ({ finishReason } = await streamCompletion({ ...request, toolChoice: "none" }));
      break;
    }
    finishReason = result.finishReason;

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

    for (const { id, name, args, output, evidence } of outputs) {
      toolCalls.push({ name, args, result: output });
      if (evidence) steps.push(evidence); // propose_* calls look nothing up
      messages.push({ role: "tool", tool_call_id: id, content: JSON.stringify(output) });
    }
  }

  return { reply, toolCalls, finishReason, evidence: { steps } };
};
