/**
 * Checks after the fact that each rupee amount in a reply came from somewhere.
 *
 * The prompt tells the model to use only numbers the tools returned. This checks
 * it: every ₹ amount in the reply must match a number in this turn's tool
 * results, the sum or difference of two of them, or a number the user wrote in
 * the conversation. An amount that matches none of these is "unverified". The
 * reply is already streamed by then, so it is not blocked: the "Show your work"
 * panel shows a warning, and the server logs it.
 *
 * Unverified does not always mean wrong: a figure worked out in more than one
 * step (a monthly average × 12, say) can't be matched. It means "check this one".
 */

// ₹1,25,000.50 · Rs. 500 · INR 2,000 · ₹1.2 lakh · ₹2.5 crore · ₹12k · ₹3L
const AMOUNT_RE = /(?:₹|\bRs\.?|\bINR)\s*(\d[\d,]*(?:\.\d+)?)(?:\s*(lakhs?|lacs?|crores?|cr|k|l)\b)?/gi;
const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/g;
const DATE_RE = /\d{4}-\d{2}(?:-\d{2})?(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2})?)?/g;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

const MULTIPLIER = { k: 1e3, l: 1e5, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7 };
const MAX_PAIRED = 300; // sums and differences are checked among this many tool numbers

const toNumber = (text) => Number(text.replace(/,/g, ""));

/**
 * One amount as written, with how far off it may be. A figure written rounded
 * (₹12,300, ₹1.2 lakh) may be off by half its last digit, at most 5%; any other
 * figure by ₹1, which covers paise.
 */
const parseAmount = (numText, unitText) => {
  const digits = numText.replace(/,/g, "");
  const scale = unitText ? MULTIPLIER[unitText.toLowerCase()] : 1;
  const value = Number(digits) * scale;
  const [int, frac = ""] = digits.split(".");
  const trailingZeros = int.length > 1 ? int.match(/0*$/)[0].length : 0;
  const step = (frac ? 10 ** -frac.length : 10 ** trailingZeros) * scale;
  return { value, tolerance: Math.max(1, Math.min(step / 2, value * 0.05)) };
};

/** Rupee amounts written in a text, deduplicated by how they are written. */
export const amountsIn = (text) => {
  const seen = new Map();
  for (const m of text.matchAll(AMOUNT_RE)) {
    const label = m[0].trim().replace(/[,.]$/, "");
    if (!seen.has(label)) seen.set(label, { text: label, ...parseAmount(m[1].replace(/[,.]$/, ""), m[2]) });
  }
  return [...seen.values()];
};

// Every number in a free text, as written, with or without ₹. Dates and ids are left out.
const numbersInText = (text) => {
  const plain = text.replace(UUID_RE, " ").replace(DATE_RE, " ");
  return [
    ...[...plain.matchAll(NUMBER_RE)].map((m) => toNumber(m[0])),
    ...amountsIn(plain).map((a) => a.value),
  ].filter(Number.isFinite);
};

// Every number in a tool result: number fields, and numbers inside its text fields.
const numbersInValue = (value, key = "") => {
  if (typeof value === "number") return Number.isFinite(value) ? [value] : [];
  if (typeof value === "string") return /(^|_)id$/i.test(key) ? [] : numbersInText(value);
  if (Array.isArray(value)) return value.flatMap((v) => numbersInValue(v, key));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => numbersInValue(v, k));
  return [];
};

const unique = (numbers) => [...new Set(numbers.map((n) => Math.abs(n)))];

/**
 * @param {object} p
 * @param {string} p.reply          - the assistant's answer
 * @param {object[]} [p.toolResults] - what the tools returned this turn (the model saw these)
 * @param {string[]} [p.context]     - user messages and earlier turns of the conversation
 * @returns {{checked: number, unverified: string[]}} unverified amounts as the reply wrote them
 */
export const checkReplyNumbers = ({ reply, toolResults = [], context = [] }) => {
  const amounts = amountsIn(reply ?? "");
  if (amounts.length === 0) return { checked: 0, unverified: [] };

  const fromTools = unique(toolResults.flatMap((r) => numbersInValue(r)));
  const known = [0, ...fromTools, ...unique(context.flatMap(numbersInText))];
  const paired = fromTools.slice(0, MAX_PAIRED);

  const near = (n, { value, tolerance }) => Math.abs(n - value) <= tolerance;
  const matchesPair = (amount) => {
    for (let i = 0; i < paired.length; i++) {
      for (let j = i + 1; j < paired.length; j++) {
        if (near(paired[i] + paired[j], amount) || near(Math.abs(paired[i] - paired[j]), amount)) return true;
      }
    }
    return false;
  };

  const unverified = amounts
    .filter((a) => !known.some((n) => near(n, a)) && !matchesPair(a))
    .map((a) => a.text);
  return { checked: amounts.length, unverified };
};
