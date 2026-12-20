export const TABLE_NAME = "budgets";

import { supabase } from "../config/supabase.js";

/**
 * Monthly budgets: at most one per (user, category), category null = overall
 * spending. Only services/actions/ writes here (chat approvals and the
 * Budgets & Goals page share it).
 */

const fromRow = (row) =>
  row && {
    _id: row.id,
    userId: row.user_id,
    category: row.category, // null = overall spending
    amount: Number(row.amount),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

export const listBudgets = async (userId) => {
  const { data, error } = await supabase.from("budgets").select("*").eq("user_id", userId);
  if (error) throw error;
  return data.map(fromRow);
};

export const findBudgetById = async (userId, id) => {
  const { data, error } = await supabase.from("budgets").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) throw error;
  return fromRow(data);
};

const byCategory = (query, category) => (category == null ? query.is("category", null) : query.eq("category", category));

export const findBudgetByCategory = async (userId, category) => {
  const { data, error } = await byCategory(supabase.from("budgets").select("*").eq("user_id", userId), category).maybeSingle();
  if (error) throw error;
  return fromRow(data);
};

/** Creates the budget, or changes its amount when one exists for that category. */
export const setBudget = async (userId, category, amount) => {
  const update = async () => {
    const { data, error } = await byCategory(
      supabase.from("budgets").update({ amount, updated_at: new Date().toISOString() }).eq("user_id", userId),
      category
    ).select().maybeSingle();
    if (error) throw error;
    return fromRow(data);
  };

  const existing = await update();
  if (existing) return existing;

  const { data, error } = await supabase.from("budgets").insert({ user_id: userId, category, amount }).select().single();
  if (error?.code === "23505") return update(); // created by a parallel request in between
  if (error) throw error;
  return fromRow(data);
};

/** @returns {Promise<boolean>} true if a row was deleted */
export const deleteBudget = async (userId, id) => {
  const { data, error } = await supabase.from("budgets").delete().eq("user_id", userId).eq("id", id).select("id");
  if (error) throw error;
  return data.length > 0;
};
