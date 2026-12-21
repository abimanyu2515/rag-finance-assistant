import { supabase } from "../config/supabase.js";

/**
 * The two stored pieces of the cash flow forecast (schema.sql section 10):
 * the balance the user typed and the recurring series they hid. Everything
 * else is derived on request by services/cashflow/.
 */

const missingTable = (error) =>
  error?.code === "42P01" || error?.code === "PGRST205"
    ? new Error("Cash flow tables not found: run section 10 of backend-node/src/supabase/schema.sql.")
    : error;

const balanceFromRow = (row) =>
  row && { amount: Number(row.amount), asOf: row.as_of, updatedAt: row.updated_at };

export const findBalance = async (userId) => {
  const { data, error } = await supabase
    .from("cash_balances")
    .select("amount, as_of, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw missingTable(error);
  return balanceFromRow(data);
};

/** Saves (or replaces) the balance with as_of = asOf, default now. */
export const saveBalance = async (userId, amount, asOf = new Date().toISOString()) => {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("cash_balances")
    .upsert({ user_id: userId, amount, as_of: asOf, updated_at: now }, { onConflict: "user_id" })
    .select("amount, as_of, updated_at")
    .single();
  if (error) throw missingTable(error);
  return balanceFromRow(data);
};

/** Saves the balance only when the user has none. Returns true when it was saved. */
export const saveBalanceIfMissing = async (userId, amount, asOf) => {
  const { data, error } = await supabase
    .from("cash_balances")
    .upsert({ user_id: userId, amount, as_of: asOf }, { onConflict: "user_id", ignoreDuplicates: true })
    .select("user_id");
  if (error) throw missingTable(error);
  return data.length > 0;
};

export const listIgnores = async (userId) => {
  const { data, error } = await supabase
    .from("recurring_ignores")
    .select("series_key, label, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw missingTable(error);
  return data.map((row) => ({ seriesKey: row.series_key, label: row.label, createdAt: row.created_at }));
};

/** Upsert: ignoring the same series again keeps the first row. */
export const addIgnore = async (userId, seriesKey, label) => {
  const { error } = await supabase
    .from("recurring_ignores")
    .upsert({ user_id: userId, series_key: seriesKey, label }, { onConflict: "user_id,series_key", ignoreDuplicates: true });
  if (error) throw missingTable(error);
  const { data, error: readError } = await supabase
    .from("recurring_ignores")
    .select("series_key, label")
    .eq("user_id", userId)
    .eq("series_key", seriesKey)
    .single();
  if (readError) throw missingTable(readError);
  return { seriesKey: data.series_key, label: data.label };
};

export const removeIgnore = async (userId, seriesKey) => {
  const { error } = await supabase
    .from("recurring_ignores")
    .delete()
    .eq("user_id", userId)
    .eq("series_key", seriesKey);
  if (error) throw missingTable(error);
};
