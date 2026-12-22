/**
 * Records each time a guardrail fires, so they can be counted
 * (node src/scripts/guardrailReport.js). One row in public.guardrail_events
 * (schema.sql section 11) plus a log line.
 *
 * Privacy: `detail` holds categories, counts and lengths only, never the
 * message, the reply or transaction text.
 *
 * Fire and forget: logging never slows down or fails a request. Without the
 * table, events go to the server log only, with one warning.
 */

/** Every kind of event, and what it means. */
export const GUARDRAIL_KINDS = {
  rate_limited: "A per-user limit refused a chat, approve or voice request",
  input_invalid: "A chat message was refused: not text, empty or too long",
  input_blocked: "The safety check refused a user message (harm, illegal finance or manipulation)",
  output_blocked: "The safety check replaced an assistant reply",
  untrusted_text: "Prompt Guard found instructions in transaction text, which was withheld from the model",
  pii_masked: "Account, card or phone numbers, PAN, emails or UPI ids were masked before the model saw them",
  unverified_amounts: "A reply had ₹ amounts no lookup backs",
  check_failed: "A safety check errored or timed out, and the request went on without it",
  reasoning_removed: "The model leaked its reasoning into a streamed reply, which was replaced with the clean answer",
  llm_timeout: "A model call took longer than the time limit",
  client_aborted: "The user left before the reply finished, and generation stopped",
};

let tableMissing = false;
let supabasePromise;
const db = () => (supabasePromise ??= import("../../config/supabase.js").then((m) => m.supabase));

/**
 * @param {string|null} userId
 * @param {keyof GUARDRAIL_KINDS} kind
 * @param {object} [detail] - small, content-free facts: categories, counts, lengths
 */
export const logGuardrail = (userId, kind, detail = {}) => {
  console.warn(`[guardrail] ${kind}${userId ? ` user=${userId}` : ""} ${JSON.stringify(detail)}`);
  if (tableMissing || process.env.GUARDRAIL_LOG === "off") return;
  db()
    .then((supabase) => supabase.from("guardrail_events").insert({ user_id: userId ?? null, kind, detail }))
    .then(({ error }) => {
      if (!error) return;
      if (/guardrail_events/.test(error.message ?? "")) {
        tableMissing = true;
        console.warn("guardrail_events table missing: apply section 11 of schema.sql. Events go to the log only.");
      } else {
        console.warn("Couldn't save a guardrail event:", error.message);
      }
    })
    .catch((err) => console.warn("Couldn't save a guardrail event:", err?.message ?? err));
};
