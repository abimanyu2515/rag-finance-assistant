export const TABLE_NAME = "agent_actions";

import { supabase } from "../config/supabase.js";

/**
 * The action ledger (services/actions/). Agent rows are cards the chat
 * proposed: pending → executed | failed | rejected | expired, each moving
 * once. Manual rows (Budgets & Goals page) are inserted already executed or
 * failed. Every update here filters by user_id; pending-only updates also
 * filter on status, so a row never moves twice.
 */

const fromRow = (row) =>
  row && {
    _id: row.id,
    userId: row.user_id,
    origin: row.origin,
    conversationId: row.conversation_id,
    messageId: row.message_id,
    language: row.language,
    type: row.type,
    params: row.params,
    preview: row.preview,
    status: row.status,
    result: row.result,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    decidedAt: row.decided_at,
  };

/** What the browser gets: no params, no user or conversation ids. */
export const toClient = (action) =>
  action && {
    _id: action._id,
    type: action.type,
    status: action.status,
    preview: action.preview,
    result: action.result ?? null,
    createdAt: action.createdAt,
    expiresAt: action.expiresAt,
  };

const tableMissing = (error) => error?.code === "PGRST205" || error?.code === "42P01";
let warned = false;
const warnMissing = () => {
  if (warned) return;
  warned = true;
  console.warn("agent_actions table not found: run section 9 of backend-node/src/supabase/schema.sql in the Supabase SQL editor.");
};

const now = () => new Date().toISOString();
const ago = (ms) => new Date(Date.now() - ms).toISOString();

export const insertAction = async (row) => {
  const { data, error } = await supabase.from("agent_actions").insert(row).select().single();
  if (error) throw error;
  return fromRow(data);
};

export const findActionById = async (userId, id) => {
  const { data, error } = await supabase.from("agent_actions").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) throw error;
  return fromRow(data);
};

const pendingUnclaimed = (query) => query.eq("status", "pending").is("decided_at", null);

/** Changes a card that nobody has decided on yet. @returns the row, or null */
export const updatePendingAction = async (userId, id, patch) => {
  const { data, error } = await pendingUnclaimed(
    supabase.from("agent_actions").update(patch).eq("user_id", userId).eq("id", id)
  ).select().maybeSingle();
  if (error) throw error;
  return fromRow(data);
};

/**
 * The claim step: marks a pending, unexpired card as being decided, so a
 * double click or a second tab can't run it twice.
 * @returns the claimed row, or null when it can't be claimed
 */
export const claimAction = async (userId, id) => {
  const { data, error } = await pendingUnclaimed(
    supabase.from("agent_actions").update({ decided_at: now() }).eq("user_id", userId).eq("id", id)
  ).gt("expires_at", now()).select().maybeSingle();
  if (error) throw error;
  return fromRow(data);
};

/** Final state after a claim (or for a manual row's log). Only a pending row moves. */
export const finishAction = async (userId, id, status, result = null) => {
  const { data, error } = await supabase
    .from("agent_actions")
    .update({ status, result })
    .eq("user_id", userId)
    .eq("id", id)
    .eq("status", "pending")
    .select()
    .maybeSingle();
  if (error) throw error;
  return fromRow(data);
};

/** Marks pending, unclaimed cards expired. Used for replaced cards and unsaved replies. */
export const expireActions = async (userId, ids, reason) => {
  if (ids.length === 0) return;
  const { error } = await pendingUnclaimed(
    supabase.from("agent_actions").update({ status: "expired", result: { reason } }).eq("user_id", userId).in("id", ids)
  );
  if (error) throw error;
};

/** Pending, unclaimed cards of one conversation (for the replacement rule). */
export const findPendingInConversation = async (userId, conversationId) => {
  const { data, error } = await pendingUnclaimed(
    supabase.from("agent_actions").select("*").eq("user_id", userId).eq("conversation_id", conversationId)
  );
  if (error) throw error;
  return data.map(fromRow);
};

/** Ties this turn's cards to the saved assistant reply. */
export const linkActionsToMessage = async (userId, ids, messageId) => {
  if (ids.length === 0) return;
  const { error } = await supabase.from("agent_actions").update({ message_id: messageId }).eq("user_id", userId).in("id", ids);
  if (error) throw error;
};

/** Every card of a conversation, oldest first. [] before the migration is applied. */
export const listConversationActions = async (userId, conversationId) => {
  const { data, error } = await supabase
    .from("agent_actions")
    .select("*")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .not("message_id", "is", null)
    .order("created_at");
  if (tableMissing(error)) {
    warnMissing();
    return [];
  }
  if (error) throw error;
  return data.map(fromRow);
};

/**
 * Lazy cleanup, run before any read of actions (no scheduler):
 *  - past expires_at and never claimed → expired
 *  - never tied to a saved reply after 5 minutes → expired (orphan of a failed save)
 *  - claimed over 2 minutes ago and still pending → failed (the process died mid-way)
 */
export const expireStaleActions = async (userId) => {
  const updates = [
    pendingUnclaimed(
      supabase.from("agent_actions").update({ status: "expired", result: { reason: "Expired after 24 hours without a decision." } }).eq("user_id", userId)
    ).lte("expires_at", now()),
    pendingUnclaimed(
      supabase.from("agent_actions").update({ status: "expired", result: { reason: "The reply was not saved." } }).eq("user_id", userId)
    ).is("message_id", null).lt("created_at", ago(5 * 60_000)),
    supabase
      .from("agent_actions")
      .update({ status: "failed", result: { reason: "Interrupted, nothing was confirmed. Ask again." } })
      .eq("user_id", userId)
      .eq("status", "pending")
      .lt("decided_at", ago(2 * 60_000)),
  ];
  for (const query of updates) {
    const { error } = await query;
    if (tableMissing(error)) return warnMissing();
    if (error) throw error;
  }
};
