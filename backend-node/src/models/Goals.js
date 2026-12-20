export const TABLE_NAME = "goals";

import { supabase } from "../config/supabase.js";

/**
 * Savings goals and their contributions. A goal's saved total is the sum of
 * its contributions (withdrawals are negative), never stored. Only
 * services/actions/ writes here.
 */

const fromRow = (row, saved = 0) =>
  row && {
    _id: row.id,
    userId: row.user_id,
    name: row.name,
    targetAmount: Number(row.target_amount),
    deadline: row.deadline, // "YYYY-MM-DD"
    saved,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

const PAGE = 1000; // PostgREST returns at most this many rows per request

const savedByGoal = async (userId, goalIds) => {
  const totals = new Map(goalIds.map((id) => [id, 0]));
  if (goalIds.length === 0) return totals;
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("goal_contributions")
      .select("goal_id, amount")
      .eq("user_id", userId)
      .in("goal_id", goalIds)
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw error;
    for (const c of data) totals.set(c.goal_id, Math.round((totals.get(c.goal_id) + Number(c.amount)) * 100) / 100);
    if (data.length < PAGE) return totals;
  }
};

/** Every goal of the user with its saved total, oldest first. */
export const listGoals = async (userId) => {
  const { data, error } = await supabase.from("goals").select("*").eq("user_id", userId).order("created_at");
  if (error) throw error;
  const saved = await savedByGoal(userId, data.map((g) => g.id));
  return data.map((g) => fromRow(g, saved.get(g.id)));
};

export const findGoalById = async (userId, id) => {
  const { data, error } = await supabase.from("goals").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return fromRow(data, (await savedByGoal(userId, [id])).get(id));
};

export const countGoals = async (userId) => {
  const { count, error } = await supabase.from("goals").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (error) throw error;
  return count ?? 0;
};

/** Throws the Postgres error; code 23505 means the name is taken. */
export const createGoal = async (userId, { name, targetAmount, deadline }) => {
  const { data, error } = await supabase
    .from("goals")
    .insert({ user_id: userId, name, target_amount: targetAmount, deadline })
    .select()
    .single();
  if (error) throw error;
  return fromRow(data, 0);
};

/** @param {{name?, targetAmount?, deadline?}} changes  @returns the goal, or null if it is gone */
export const updateGoal = async (userId, id, changes) => {
  const patch = { updated_at: new Date().toISOString() };
  if (changes.name !== undefined) patch.name = changes.name;
  if (changes.targetAmount !== undefined) patch.target_amount = changes.targetAmount;
  if (changes.deadline !== undefined) patch.deadline = changes.deadline;

  const { data, error } = await supabase.from("goals").update(patch).eq("user_id", userId).eq("id", id).select().maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return fromRow(data, (await savedByGoal(userId, [id])).get(id));
};

/** Contributions go with it (on delete cascade). @returns {Promise<boolean>} */
export const deleteGoal = async (userId, id) => {
  const { data, error } = await supabase.from("goals").delete().eq("user_id", userId).eq("id", id).select("id");
  if (error) throw error;
  return data.length > 0;
};

export class ContributionError extends Error {
  /** @param {"goal_not_found"|"below_zero"} code  @param {number} [saved] */
  constructor(code, saved) {
    super(code);
    this.code = code;
    this.saved = saved;
  }
}

/**
 * Adds (amount > 0) or withdraws (amount < 0) goal money through the
 * add_goal_contribution RPC, which locks the goal so the total never goes
 * below ₹0. Throws ContributionError for a missing goal or a too large withdrawal.
 * @returns {Promise<number>} the new saved total
 */
export const addContribution = async (userId, goalId, amount, note = null) => {
  const { data, error } = await supabase.rpc("add_goal_contribution", {
    p_user_id: userId,
    p_goal_id: goalId,
    p_amount: amount,
    p_note: note,
  });
  if (error?.code === "PGRST202") {
    throw new Error("add_goal_contribution RPC not found: run section 9 of backend-node/src/supabase/schema.sql in the Supabase SQL editor.");
  }
  if (error?.message === "goal_not_found") throw new ContributionError("goal_not_found");
  if (error?.message === "below_zero") throw new ContributionError("below_zero", Number(error.details));
  if (error) throw error;
  return Number(data);
};
