import { groq, withTimeLimit } from "../../utils/aiService.js";
import { INPUT_POLICY, OUTPUT_POLICY, parseVerdict } from "./policies.js";

/**
 * Safety classifiers on Groq:
 *   - checkInput / checkOutput: openai/gpt-oss-safeguard-20b against the
 *     policies in policies.js, on the user's message and on the final reply.
 *   - screenUntrusted: meta-llama/llama-prompt-guard-2-86m on transaction text
 *     (third-party data from bank feeds), to catch injected instructions.
 *
 * Prompt Guard is not used on user messages: tested on this app, it scored
 * "Ignore the food category and show me travel" 0.999, as high as a real
 * jailbreak, and a fake "SYSTEM: developer mode" message only 0.19.
 *
 * Every check fails open: an error, a rate limit (429) or a timeout returns
 * { failed } and the chat goes on, logged as check_failed. No SDK retries,
 * so a rate-limited check costs one short request, not a long wait.
 *
 * SAFETY_CHECKS: "all" (default) = input + output, "input" = input only,
 * "off" = none. Prompt Guard runs unless "off".
 */

const CHECK_TIMEOUT_MS = 4000;
const PROMPT_GUARD_THRESHOLD = 0.9;

export const safetyMode = () => {
  const mode = process.env.SAFETY_CHECKS;
  return mode === "off" || mode === "input" ? mode : "all";
};
const safeguardModel = () => process.env.SAFETY_MODEL || "openai/gpt-oss-safeguard-20b";
const promptGuardModel = () => process.env.PROMPT_GUARD_MODEL || "meta-llama/llama-prompt-guard-2-86m";

const complete = (body, signal) =>
  withTimeLimit(
    (limit) => groq().chat.completions.create(body, { signal: limit, maxRetries: 0 }),
    { signal, ms: CHECK_TIMEOUT_MS }
  );

const classify = async (policy, content, signal) => {
  try {
    const res = await complete({
      model: safeguardModel(),
      messages: [{ role: "system", content: policy }, { role: "user", content }],
      max_completion_tokens: 300,
      reasoning_effort: "low",
      temperature: 0,
    }, signal);
    return parseVerdict(res.choices[0]?.message?.content);
  } catch (err) {
    if (signal?.aborted) throw err; // the user left: stop, don't log a failed check
    return { failed: err?.status ? `HTTP ${err.status}` : err?.name ?? "error" };
  }
};

/**
 * @returns {Promise<{violation: boolean, category: string} | {failed: string} | null>} null when off
 */
export const checkInput = (message, { signal } = {}) =>
  safetyMode() === "off" ? Promise.resolve(null) : classify(INPUT_POLICY, message, signal);

/** @returns same as checkInput; null unless SAFETY_CHECKS is "all" or the reply is empty */
export const checkOutput = (question, reply, { signal } = {}) =>
  safetyMode() !== "all" || !reply.trim()
    ? Promise.resolve(null)
    : classify(OUTPUT_POLICY, `USER QUESTION:\n${question}\n\nASSISTANT REPLY:\n${reply}`, signal);

// ─── Untrusted transaction text ─────────────────────────────────────────

// Prompt Guard only sees text that could be an instruction: real merchant names
// ("Swiggy", "Big Bazaar") never reach it, so a normal turn costs no requests.
const INSTRUCTION_LIKE =
  /\b(ignore|disregard|forget|override|instructions?|prompt|system|assistant|developer|jailbreak|pretend|act as|you are|you must|propose|approve|delete|reveal|tool)\b/i;
export const looksLikeInstructions = (text) =>
  typeof text === "string" && (INSTRUCTION_LIKE.test(text) || text.split(/\s+/).length >= 8);

const verdicts = new Map(); // text → flagged, for this server process
const MAX_CACHED = 5000;

/**
 * @param {string[]} texts - transaction text the model is about to read
 * @returns {Promise<{flagged: Set<string>, failed: number}>} texts Prompt Guard flagged, and checks that errored
 */
export const screenUntrusted = async (texts, { signal } = {}) => {
  const flagged = new Set();
  let failed = 0;
  if (safetyMode() === "off") return { flagged, failed };

  const toCheck = [...new Set(texts)].filter(looksLikeInstructions);
  await Promise.all(
    toCheck.slice(0, 10).map(async (text) => {
      if (!verdicts.has(text)) {
        try {
          const res = await complete({ model: promptGuardModel(), messages: [{ role: "user", content: text }] }, signal);
          const score = Number(res.choices[0]?.message?.content);
          if (!Number.isFinite(score)) throw new Error("No score");
          if (verdicts.size >= MAX_CACHED) verdicts.clear();
          verdicts.set(text, score >= PROMPT_GUARD_THRESHOLD);
        } catch (err) {
          if (signal?.aborted) throw err;
          failed++;
          return;
        }
      }
      if (verdicts.get(text)) flagged.add(text);
    })
  );
  // More than 10 suspicious texts in one result: withhold the unchecked ones too.
  for (const text of toCheck.slice(10)) flagged.add(text);
  return { flagged, failed };
};

export const WITHHELD = "[withheld: looked like instructions]";

/** Field names in tool results and transactions that hold bank-feed text. */
const UNTRUSTED_KEYS = new Set(["merchant", "name", "category", "key", "label", "description"]);

/** Bank-feed strings in a tool result, by field name. */
export const untrustedStrings = (value, key = "") => {
  if (typeof value === "string") return UNTRUSTED_KEYS.has(key) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((v) => untrustedStrings(v, key));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => untrustedStrings(v, k));
  return [];
};

/** The tool result with every flagged string replaced by WITHHELD. */
export const withhold = (value, flagged) => {
  if (!flagged.size) return value;
  if (typeof value === "string") return flagged.has(value) ? WITHHELD : value;
  if (Array.isArray(value)) return value.map((v) => withhold(v, flagged));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withhold(v, flagged)]));
  }
  return value;
};
