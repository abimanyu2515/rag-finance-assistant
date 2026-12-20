import { supabase } from "../config/supabase.js";
import { startOfDay, endOfDay } from "./toolArgs.js";

/**
 * Wraps the transaction_stats RPC (schema.sql section 7b), shared by the chat
 * tools (utils/financeTools.js) and the budget and goal figures
 * (services/actions/status.js). `from` / `to` are IST days, `to` inclusive;
 * null means open ended. Rows: { key, type, total, count }.
 */
export const stats = async (userId, { from, to, groupBy = "none", type = null, category = null, merchant = null }) => {
  const { data, error } = await supabase.rpc("transaction_stats", {
    p_user_id: userId,
    p_from: startOfDay(from),
    p_to: endOfDay(to),
    p_group_by: groupBy,
    p_type: type,
    p_category: category,
    p_merchant: merchant,
  });
  if (error?.code === "PGRST202") {
    throw new Error("transaction_stats RPC not found: run section 7b of backend-node/src/supabase/schema.sql in the Supabase SQL editor.");
  }
  if (error) throw error;
  return data.map((r) => ({ key: r.group_key, type: r.type, total: Number(r.total), count: Number(r.txn_count) }));
};

/** The user's debit category names over all time, largest total first. */
export const debitCategories = async (userId) => {
  const rows = await stats(userId, { groupBy: "category", type: "debit" });
  return rows.sort((a, b) => b.total - a.total).map((r) => r.key);
};
