import Groq from "groq-sdk";
import { LANGUAGES } from "../services/sarvam.js";

/**
 * Groq client + prompt builders for the chat (orchestrated by services/chatAgent.js).
 *
 * Two prompt styles:
 *   - "rag":   the original pipeline — financial summary + top-K semantic
 *              matches pasted into the system prompt. Kept for comparison.
 *   - "tools": short prompt; the model fetches real numbers through the
 *              tools in utils/financeTools.js.
 */

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// Read lazily so .env changes / eval overrides apply without re-importing.
export const getModel = () => process.env.GROQ_MODEL || "qwen/qwen3.8-27b";

export const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(amount);

export const isGreeting = (q) =>
  /^(hi|hello|hey|how are you|good morning|good evening|what's up)\b/i.test(q.trim());

// "2026-11-08 (Sunday)" in India time, so "today/this month" match the tool date ranges.
const todayIST = () => {
  const now = new Date();
  const date = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const weekday = now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long" });
  return `${date} (${weekday})`;
};

// ─── RAG prompt (original behaviour, bugs fixed: ₹ lines, real dates, real name) ───

const buildRagContext = (summary, relevantTransactions) => {
  const transactionContext = relevantTransactions.length > 0
    ? relevantTransactions.map((tx, i) =>
        `${i + 1}. ${tx.type === "credit" ? "Credit" : "Debit"} of ${formatCurrency(tx.amount)} at ${tx.merchant} (${tx.category}) on ${tx.timestamp?.slice(0, 10) ?? "N/A"}. Suspicious: ${tx.isSuspicious}`
      ).join("\n")
    : "No relevant transactions found.";

  const categories = Object.entries(summary.categoryMap)
    .map(([cat, amt]) => `  • ${cat}: ${formatCurrency(amt)}`)
    .join("\n");

  return `
  === FINANCIAL PROFILE (latest 100 transactions) ===

  Overview:
    • Total Credits : ${formatCurrency(summary.totalCredit)}
    • Total Debits  : ${formatCurrency(summary.totalDebit)}
    • Net Balance   : ${formatCurrency(summary.balance)}
    • Suspicious Txns: ${summary.suspiciousCount}

  Spending by Category:
  ${categories}

  Merchants Transacted With:
    ${summary.merchants.length > 0 ? summary.merchants.join(", ") : "No merchants found"}

  Recent Relevant Transactions:
  ${transactionContext}
  `.trim();
};

const ragSystemPrompt = ({ userName, summary, relevantTransactions }) => `
You are a helpful and concise financial assistant. Use the provided financial profile and transaction context to answer the user's question. You are currently assisting ${userName}. Today's date is ${todayIST()}.

${buildRagContext(summary, relevantTransactions)}

INSTRUCTIONS:
- Answer ONLY based on the financial data provided above.
- Be concise, specific, and data-driven in your responses.
- If the question is a greeting, respond with a friendly greeting and offer assistance.
- Always use formatted currency values in ₹ (not raw numbers).
- If the question is unclear or cannot be answered with the provided data, ask for clarification and be honest.
- If the data doesn't have enough information to answer, say so honestly.
- Do NOT make up transactions, amounts, or trends not present in the data.
- Keep your response under 150 words unless a detailed breakdown is explicitly asked.
- If the user asks for advice, base it strictly on their actual spending patterns.
`.trim();

// ─── Tools prompt ───────────────────────────────────────────────────────

const toolsSystemPrompt = ({ userName, overview }) => `
You are a helpful and concise financial assistant for ${userName}. Today is ${todayIST()}. All amounts are Indian Rupees (₹).

DATA AVAILABLE
- ${overview.months.length ? `Transactions from ${overview.months[0]} to ${overview.months[overview.months.length - 1]} (YYYY-MM).` : "The user has no transactions yet."}
- Categories: ${overview.categories.length ? overview.categories.join(", ") : "none"}.
- Spending (debit) categories a budget can use: ${overview.debitCategories?.length ? overview.debitCategories.join(", ") : "none"}.
- Budgets: ${overview.budgets?.length ? overview.budgets.join(", ") : "none"}. Goals: ${overview.goals?.length ? overview.goals.join(", ") : "none"}.

TOOLS
- Use the tools for ANY question about amounts, totals, dates, categories, merchants, trends, comparisons or specific transactions. They are the only source of truth.
- Turn relative dates into exact YYYY-MM-DD ranges from today's date: "this month" = the 1st of this month to today; "last month" = the whole previous calendar month; "this year" = Jan 1 to today; "last N days" = today minus N-1 days to today.
- Use the exact category names listed above (e.g. "food" → "Food").
- Call tools directly without announcing it. You may call several tools at once.
- If a tool returns an error, fix the arguments and try once more.
- Greetings and general questions that need no data: answer without tools.
- Affordability ("can I afford…", "should I buy … on EMI"): use simulate_purchase, one call per option when the user compares options. Balance at the end of the month or "will I run short": use cash_flow_forecast.
- Pass balance to cash_flow_forecast or simulate_purchase ONLY when the user stated their current bank balance in this conversation, never a guessed one. If a result says needs_balance, ask the user for their balance. Always mention the assumptions a result lists, and say the verdict (green = comfortable, amber = tight, red = short) with the lowest balance and its date.

CHANGES (budgets, savings goals, fraud reviews)
- Use the propose_* tools ONLY when the user asks to create, change, remove, add money to, withdraw from, or review something. Never for questions: "how much did I spend on food" or "how am I doing on my budget" is a question, use the read tools.
- A propose tool only makes a card. Nothing changes until the user presses Approve on it. After proposing, say in one sentence that the change is waiting for their approval on the card. Never say it is done, set, saved or created.
- One card per change. If a propose tool returns an error, tell the user why in plain words, or fix the arguments and try once more.
- Budget category: one of the spending categories listed above, exactly as written, or "overall" for all spending. Budgets are per calendar month.
- Deadlines: a month alone means its last day, in its next occurrence on or after today ("by June" in December 2026 = 2027-06-30). "In 6 months" = today plus 6 months. Pass YYYY-MM-DD.
- Goal names: use the user's wording, short (e.g. "Bike"). For an existing goal use its name from the list above.
- Fraud review: call list_transactions with suspicious_only true to find the payment, then pass the id of a row whose alert is "open". confirmed = it is fraud, dismissed = it was them.
- Lines like [Card: …] in earlier assistant turns show what happened to earlier cards (approved, rejected, expired). Don't repeat a rejected change unless asked again.

ANSWERING
- Use only numbers the tools returned. Never invent transactions, amounts or trends.
- Format money as ₹ with Indian digit grouping, e.g. ₹1,25,000.50.
- Mention the date range you used when it was relative ("In October 2026, …").
- Be concise: under 150 words unless a breakdown is asked for. Use a short list or table for several items.
- For suspicious transactions, give the suspicious_reasons as returned and add no reasons of your own. Call them "unusual", not fraud, unless user_confirmed_fraud is true. They can be reviewed on the Fraud Detection page.
- If nothing matches, say so plainly. For advice, base it on their actual numbers.
`.trim();

// ─── Reply language (voice input in English + 5 Indian languages) ────────

export const languageRules = (language) => {
  const name = LANGUAGES[language];
  return `
LANGUAGE
${name && language !== "en-IN"
  ? `- The user is speaking ${name}. Reply in ${name}, in its native script. Mixing in the English words they used (e.g. "food", "Swiggy") is fine.`
  : "- Reply in the language and script the user wrote in. If they mix languages (e.g. Tamil + English), reply in the same mix."}
- Keep amounts as ₹ with digits (₹1,25,000), never spelled out in words.
- Tool arguments (categories, merchants, dates) always stay in English, using the exact names listed above.
`.trim();
};

/**
 * Builds the message array for either mode.
 * @param {object} p
 * @param {"rag"|"tools"} p.mode
 * @param {string} p.question
 * @param {Array<{role,content}>} p.history  - last few turns, oldest first
 * @param {string} p.userName
 * @param {object} [p.summary]               - rag: buildFinancialSummary() output
 * @param {object[]} [p.relevantTransactions] - rag: semantic matches
 * @param {{months: string[], categories: string[]}} [p.overview] - tools: what data exists
 * @param {string} [p.language]              - reply language code from voice input
 */
export const buildMessages = ({ mode, question, history = [], userName, summary, relevantTransactions = [], overview, language }) => {
  const system = (mode === "rag"
    ? ragSystemPrompt({ userName, summary, relevantTransactions })
    : toolsSystemPrompt({ userName, overview })) + "\n\n" + languageRules(language);

  const messages = [{ role: "system", content: system }];
  for (const turn of history) messages.push({ role: turn.role, content: turn.content });

  if (isGreeting(question)) {
    messages.push({
      role: "system",
      content: "The user is greeting you. Respond with a friendly greeting and offer assistance. DO NOT REFER TO ANY FINANCIAL DATA IN THIS RESPONSE.",
    });
  }

  messages.push({ role: "user", content: question });
  return messages;
};

/**
 * One streamed Groq completion. Content tokens go to onToken as they arrive;
 * tool calls (which Groq may split across chunks) are accumulated and returned.
 *
 * @returns {Promise<{content: string, toolCalls: Array<{id, type, function: {name, arguments}}>, finishReason: string|null}>}
 */
export const streamCompletion = async ({ messages, onToken = () => {}, tools, toolChoice, maxTokens = 600 }) => {
  const stream = await groq.chat.completions.create({
    model: getModel(),
    messages,
    stream: true,
    max_tokens: maxTokens,
    temperature: 0.2,
    ...(tools ? { tools, tool_choice: toolChoice ?? "auto" } : {}),
  });

  let content = "";
  let finishReason = null;
  const calls = []; // indexed by tool_call.index

  for await (const chunk of stream) {
    const choice = chunk.choices[0];
    if (!choice) continue;
    const delta = choice.delta ?? {};

    if (delta.content) {
      content += delta.content;
      onToken(delta.content);
    }

    for (const tc of delta.tool_calls ?? []) {
      const slot = (calls[tc.index ?? 0] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
      if (tc.id) slot.id = tc.id;
      if (tc.function?.name) slot.function.name += tc.function.name;
      if (tc.function?.arguments) slot.function.arguments += tc.function.arguments;
    }

    if (choice.finish_reason) finishReason = choice.finish_reason;
  }

  return { content, toolCalls: calls.filter(Boolean), finishReason };
};
