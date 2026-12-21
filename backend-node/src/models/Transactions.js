export const TABLE_NAME = 'transactions';

import { supabase } from "../config/supabase.js";

const COLUMNS =
  "id, user_id, amount, category, merchant, name, type, is_suspicious, timestamp, fraud_score, fraud_reasons, fraud_review";

/**
 * Thin data-access layer for the `transactions` table.
 * Field names are mapped snake_case (Postgres) <-> camelCase (app code)
 * here, at the boundary, so the rest of the app keeps using the same
 * shape it always has (amount, merchant, isSuspicious, timestamp, ...).
 */

export const fromRow = (row) =>
  row && {
    _id: row.id,
    userId: row.user_id,
    amount: Number(row.amount),
    category: row.category,
    merchant: row.merchant,
    name: row.name,
    type: row.type,
    isSuspicious: row.is_suspicious,
    timestamp: row.timestamp,
    fraudScore: row.fraud_score,
    fraudReasons: row.fraud_reasons, // [{ code, text, contribution }] on alerts, else null
    fraudReview: row.fraud_review, // 'confirmed' | 'dismissed' | null
  };

export const findTransactionsByUser = async (
  userId,
  { sort = "desc", limit = 100 } = {}
) => {
  const { data, error } = await supabase
    .from("transactions")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("timestamp", { ascending: sort === "asc" })
    .limit(limit);

  if (error) throw error;
  return data.map(fromRow);
};

const SORTS = {
  newest: ["timestamp", false],
  oldest: ["timestamp", true],
  largest: ["amount", false],
  smallest: ["amount", true],
};

// Labels the transaction_stats RPC gives to rows with no category / merchant.
const NULL_GROUP_LABEL = { category: "Uncategorized", merchant: "Unknown" };

/**
 * Filtered, sorted, paged transactions plus the total match count. Used by the
 * list_transactions chat tool and the "Show your work" endpoint. Null filters
 * are ignored; callers validate the values (utils/toolArgs.js).
 *
 * start (inclusive) / end (exclusive) are timestamps. `category` matches
 * case-insensitively and `merchant` is a substring match, like the RPC's
 * filters; groupBy + groupKey select exactly one of the RPC's groups.
 *
 * @returns {Promise<{rows: object[], count: number}>}
 */
export const findTransactionsByFilters = async (
  userId,
  { start, end, type, category, merchant, minAmount, maxAmount, suspiciousOnly, groupBy, groupKey, ids, sort = "newest", limit = 10, offset = 0 } = {}
) => {
  let q = supabase
    .from("transactions")
    .select(COLUMNS, { count: "exact" })
    .eq("user_id", userId);

  if (ids) q = q.in("id", ids);
  if (start) q = q.gte("timestamp", start);
  if (end) q = q.lt("timestamp", end);
  if (type) q = q.eq("type", type);
  if (category) q = q.ilike("category", category);
  if (merchant) q = q.ilike("merchant", `%${merchant}%`);
  if (minAmount != null) q = q.gte("amount", minAmount);
  if (maxAmount != null) q = q.lte("amount", maxAmount);
  if (suspiciousOnly) q = q.eq("is_suspicious", true);
  if (groupBy) {
    q = groupKey === NULL_GROUP_LABEL[groupBy]
      ? q.or(`${groupBy}.is.null,${groupBy}.eq.${groupKey}`)
      : q.eq(groupBy, groupKey);
  }

  const [column, ascending] = SORTS[sort];
  const { data, error, count } = await q
    .order(column, { ascending })
    .order("id") // tie-break, so pages don't overlap
    .range(offset, offset + limit - 1);

  if (error) throw error;
  return { rows: data.map(fromRow), count: count ?? data.length };
};

export const getAllTransactionsForIngest = async () => {
  const { data, error } = await supabase
    .from("transactions")
    .select(`${COLUMNS}, embedding`);

  if (error) throw error;
  return data.map((row) => ({ ...fromRow(row), embedding: row.embedding }));
};

export const updateTransactionEmbedding = async (id, embedding) => {
  const { error } = await supabase
    .from("transactions")
    .update({ embedding })
    .eq("id", id);

  if (error) throw error;
};
/**
 * Inserts rows (snake_case, with user_id/source/external_id set), skipping any
 * that already exist for the same (user_id, source, external_id). Returns only
 * the newly inserted rows, mapped to the app shape.
 */
export const upsertTransactions = async (rows) => {
  if (rows.length === 0) return [];

  const { data, error } = await supabase
    .from("transactions")
    .upsert(rows, { onConflict: "user_id,source,external_id", ignoreDuplicates: true })
    .select(COLUMNS);

  if (error) throw error;
  return data.map(fromRow);
};

export const deleteTransactionsBySource = async (userId, source) => {
  const { error, count } = await supabase
    .from("transactions")
    .delete({ count: "exact" })
    .eq("user_id", userId)
    .eq("source", source);

  if (error) throw error;
  return count ?? 0;
};

// ─── Fraud detection (services/fraud/) ──────────────────────────────────

const PAGE = 1000; // PostgREST returns at most this many rows per request

/** Every debit of the user, oldest first. */
export const findAllDebits = async (userId) => {
  const rows = [];
  for (;;) {
    const { data, error } = await supabase
      .from("transactions")
      .select(COLUMNS)
      .eq("user_id", userId)
      .eq("type", "debit")
      .order("timestamp")
      .order("id")
      .range(rows.length, rows.length + PAGE - 1);

    if (error) throw error;
    rows.push(...data.map(fromRow));
    if (data.length < PAGE) return rows;
  }
};

/** @param {Array<{ id: string, score: number|null, reasons: object[]|null }>} scores */
export const saveFraudScores = async (userId, scores) => {
  if (scores.length === 0) return;
  const { error } = await supabase.rpc("apply_fraud_scores", { p_user_id: userId, p_rows: scores });
  if (error?.code === "PGRST202") {
    throw new Error("apply_fraud_scores RPC not found: run the fraud detection migration in backend-node/src/supabase/schema.sql.");
  }
  if (error) throw error;
};

export const FRAUD_STATUSES = ["open", "confirmed", "dismissed"];

// An alert is a row with reasons; "open" means not reviewed yet.
const withStatus = (query, status) => {
  const alerts = query.not("fraud_reasons", "is", null);
  return status === "open" ? alerts.is("fraud_review", null) : alerts.eq("fraud_review", status);
};

export const findFraudAlerts = async (userId, status, limit = 100) => {
  const { data, error } = await withStatus(supabase.from("transactions").select(COLUMNS).eq("user_id", userId), status)
    .order("timestamp", { ascending: false })
    .order("id")
    .limit(limit);

  if (error) throw error;
  return data.map(fromRow);
};

/** @returns {Promise<{ open, confirmed, dismissed, debits, scored }>} row counts */
export const countFraudAlerts = async (userId) => {
  const rows = () => supabase.from("transactions").select("id", { count: "exact", head: true }).eq("user_id", userId);
  const queries = {
    ...Object.fromEntries(FRAUD_STATUSES.map((status) => [status, withStatus(rows(), status)])),
    debits: rows().eq("type", "debit"),
    scored: rows().not("fraud_score", "is", null),
  };
  const counts = await Promise.all(
    Object.entries(queries).map(async ([name, query]) => {
      const { count, error } = await query;
      if (error) throw error;
      return [name, count ?? 0];
    })
  );
  return Object.fromEntries(counts);
};

export const findTransactionById = async (userId, id) => {
  const { data, error } = await supabase.from("transactions").select(COLUMNS).eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) throw error;
  return fromRow(data);
};

/**
 * Saves the user's verdict. Returns the updated alert, or null if it isn't one
 * of theirs. With onlyOpen, an alert that was reviewed in the meantime is left
 * alone and null comes back (used by chat approvals, services/actions/).
 */
export const reviewFraudAlert = async (userId, id, review, { onlyOpen = false } = {}) => {
  let q = supabase
    .from("transactions")
    .update({
      fraud_review: review,
      fraud_reviewed_at: review ? new Date().toISOString() : null,
      is_suspicious: review !== "dismissed",
    })
    .eq("user_id", userId)
    .eq("id", id)
    .not("fraud_reasons", "is", null);
  if (onlyOpen) q = q.is("fraud_review", null);
  const { data, error } = await q.select(COLUMNS).maybeSingle();

  if (error) throw error;
  return data && fromRow(data);
};

// ─── Cash flow forecast (services/cashflow/) ────────────────────────────

/** Every row of the user from `since` (a timestamp) on, oldest first, paged past PostgREST's cap. */
export const findTransactionsSince = async (userId, since) => {
  const rows = [];
  for (;;) {
    const { data, error } = await supabase
      .from("transactions")
      .select(COLUMNS)
      .eq("user_id", userId)
      .gte("timestamp", since)
      .order("timestamp")
      .order("id")
      .range(rows.length, rows.length + PAGE - 1);

    if (error) throw error;
    rows.push(...data.map(fromRow));
    if (data.length < PAGE) return rows;
  }
};

/** Timestamp of the user's earliest usable (not flagged) transaction, or null. */
export const findEarliestUsableTimestamp = async (userId) => {
  const { data, error } = await supabase
    .from("transactions")
    .select("timestamp")
    .eq("user_id", userId)
    .eq("is_suspicious", false)
    .order("timestamp")
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data?.timestamp ?? null;
};
