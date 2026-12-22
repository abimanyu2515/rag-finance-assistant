import { upsertTransactions, updateTransactionEmbedding } from "../models/Transactions.js";
import { embedTexts } from "../utils/embedService.js";
import { buildEmbeddingText } from "../utils/ingestTransactions.js";
import { scoreUser } from "./fraud/scoreUser.js";
import { cleanText, FIELD_LIMITS } from "./guardrails/sanitize.js";

const INSERT_CHUNK = 500;
const EMBED_CHUNK = 64;

const isValid = (tx) =>
  tx.externalId &&
  Number.isFinite(tx.amount) &&
  tx.amount > 0 &&
  (tx.type === "credit" || tx.type === "debit") &&
  !Number.isNaN(new Date(tx.timestamp).getTime());

/**
 * Shared import pipeline for every transaction source.
 *
 * @param {string} userId
 * @param {'demo'|'plaid'|'manual'} source
 * @param {Array<{externalId, amount, type, category, merchant, name, timestamp}>} txs
 * @returns {{ inserted: number, skipped: number, invalid: number, flagged: number, fraudError?: string, embedded: number, embedError?: string }}
 */
export const importTransactions = async (userId, source, txs) => {
  const valid = txs.filter(isValid);
  const invalid = txs.length - valid.length;

  const rows = valid.map((tx) => ({
    user_id: userId,
    source,
    external_id: String(tx.externalId),
    amount: Math.round(tx.amount * 100) / 100,
    type: tx.type,
    // Bank-feed text reaches the model: hidden characters removed, lengths capped.
    category: cleanText(tx.category, FIELD_LIMITS.category),
    merchant: cleanText(tx.merchant, FIELD_LIMITS.merchant),
    name: cleanText(tx.name ?? tx.merchant, FIELD_LIMITS.name),
    timestamp: new Date(tx.timestamp).toISOString(),
  }));

  const inserted = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    inserted.push(...(await upsertTransactions(rows.slice(i, i + INSERT_CHUNK))));
  }

  // Score before embedding, so alerts appear even when Ollama is down. If scoring
  // fails the rows are kept, and the fraud page's "Scan again" retries it.
  let flagged = 0;
  let fraudError;
  if (inserted.length > 0) {
    try {
      const open = new Set(await scoreUser(userId));
      flagged = inserted.filter((tx) => open.has(tx._id)).length;
    } catch (e) {
      console.error("Fraud scoring during import failed:", e.message);
      fraudError = e.message;
    }
  }

  // Embed right away so new rows are visible to semantic search. If Ollama is
  // down, the rows are kept and `node src/scripts/ingest.js` can backfill.
  let embedded = 0;
  let embedError;
  try {
    for (let i = 0; i < inserted.length; i += EMBED_CHUNK) {
      const chunk = inserted.slice(i, i + EMBED_CHUNK);
      const vectors = await embedTexts(chunk.map(buildEmbeddingText));
      await Promise.all(chunk.map((tx, j) => updateTransactionEmbedding(tx._id, vectors[j])));
      embedded += chunk.length;
    }
  } catch (e) {
    console.error("Embedding during import failed:", e.message);
    embedError = e.message;
  }

  return {
    inserted: inserted.length,
    skipped: valid.length - inserted.length,
    invalid,
    flagged,
    ...(fraudError && { fraudError }),
    embedded,
    ...(embedError && { embedError }),
  };
};
