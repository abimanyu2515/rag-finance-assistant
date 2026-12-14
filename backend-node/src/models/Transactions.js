export const TABLE_NAME = 'transactions';

import { supabase } from "../config/supabase.js";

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
  };

export const findTransactionsByUser = async (
  userId,
  { sort = "desc", limit = 100 } = {}
) => {
  const { data, error } = await supabase
    .from("transactions")
    .select("id, user_id, amount, category, merchant, name, type, is_suspicious, timestamp")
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
    .select("id, user_id, amount, category, merchant, name, type, is_suspicious, timestamp", { count: "exact" })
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
    .select("id, user_id, amount, category, merchant, name, type, is_suspicious, timestamp, embedding");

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
    .select("id, user_id, amount, category, merchant, name, type, is_suspicious, timestamp");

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
