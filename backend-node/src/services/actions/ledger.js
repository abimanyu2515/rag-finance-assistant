import { randomUUID } from "node:crypto";
import { ACTIONS, describeAction } from "./catalogue.js";
import { ActionError, DecisionError } from "./errors.js";
import {
  insertAction, updatePendingAction, claimAction, finishAction, findActionById, expireActions,
  findPendingInConversation, expireStaleActions, toClient,
} from "../../models/AgentActions.js";

/**
 * The only way budgets, goals and chat fraud reviews change:
 *  - runAction: the Budgets & Goals page (validate → execute → log, origin manual)
 *  - createTurnProposals: the chat stores pending cards (never executes)
 *  - claimForDecision + executeClaimed / reject: the approve and reject routes
 */

export const MAX_CARDS_PER_TURN = 5;
export const CARD_TTL_MS = 24 * 60 * 60 * 1000;

const asObject = (raw) => (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {});

const UNEXPECTED_FAILURE = "Something went wrong while making this change. Check your Budgets & Goals before trying again.";

// ─── Manual (Budgets & Goals page) ──────────────────────────────────────

const logManual = async (userId, type, params, preview, status, result) => {
  try {
    await insertAction({ user_id: userId, origin: "manual", type, params, preview, status, result });
  } catch (err) {
    console.error(`Couldn't log the manual ${type}:`, err); // the change itself stands
  }
};

/**
 * Validates and runs one change from the page, and logs it. Throws
 * ActionError (with .status for the HTTP answer) when it can't be done.
 * @returns {Promise<object>} the executor's result
 */
export const runAction = async (userId, { type, rawArgs }) => {
  const def = ACTIONS[type];
  if (!def || def.agentOnly) throw new ActionError("This change can't be made here.", 400);
  const args = asObject(rawArgs);
  let validated = null;
  try {
    validated = await def.validate(userId, args);
    const result = await def.execute(userId, validated.params);
    await logManual(userId, type, validated.params, validated.preview, "executed", result);
    return result;
  } catch (err) {
    if (err instanceof ActionError) {
      await logManual(userId, type, validated?.params ?? args, validated?.preview ?? {}, "failed", { reason: err.message });
    }
    throw err;
  }
};

// ─── Chat proposals ─────────────────────────────────────────────────────

/**
 * One chat turn's proposals. Owns the cap (5 cards) and the merge rule (the
 * same type and target again updates that card, same id). Proposals run one
 * after another, because chatAgent.js runs a round's tool calls in parallel.
 *
 * @param {{insert: Function, update: Function}} store  dbProposalStore or memoryProposalStore
 * @returns {{ propose: (userId, type, rawArgs) => Promise<object>, ids: () => string[] }}
 *   propose resolves to the stored card or throws ActionError
 */
export const createTurnProposals = (store) => {
  const cards = [];
  let queue = Promise.resolve();

  const propose = (userId, type, rawArgs) => {
    const run = queue.then(async () => {
      const def = ACTIONS[type];
      if (!def) throw new ActionError(`Unknown action ${type}.`);
      const { params, preview } = await def.validate(userId, asObject(rawArgs));
      const target = def.target(params);

      const same = cards.find((c) => c.type === type && c.target === target);
      if (same) {
        Object.assign(same, await store.update(same, { params, preview }));
        return same;
      }
      if (cards.length >= MAX_CARDS_PER_TURN) throw new ActionError(`One reply can propose at most ${MAX_CARDS_PER_TURN} changes.`);

      const card = { ...(await store.insert({ type, target, params, preview })), type, target };
      cards.push(card);
      return card;
    });
    queue = run.catch(() => {});
    return run;
  };

  return { propose, ids: () => cards.map((c) => c._id) };
};

/** For the eval: nothing is written. `rows` holds every card proposed. */
export const memoryProposalStore = () => {
  const rows = [];
  return {
    rows,
    async insert(card) {
      const row = { _id: randomUUID(), status: "pending", ...card };
      rows.push(row);
      return row;
    },
    async update(card, patch) {
      const row = rows.find((r) => r._id === card._id);
      Object.assign(row, patch);
      return { ...row };
    },
  };
};

const targetOf = (action) => {
  try {
    return ACTIONS[action.type]?.target(action.params) ?? null;
  } catch {
    return null;
  }
};

/**
 * Stores cards as pending agent_actions rows of one conversation and reports
 * each one (again with the same id on a merge) through onAction. A new card
 * expires an older pending card for the same target from an earlier turn,
 * so two conflicting cards can never both be approved.
 */
export const dbProposalStore = ({ userId, conversationId, language, onAction = () => {} }) => ({
  async insert({ type, target, params, preview }) {
    const row = await insertAction({
      user_id: userId,
      origin: "agent",
      conversation_id: conversationId,
      language: language ?? null,
      type,
      params,
      preview,
      status: "pending",
      expires_at: new Date(Date.now() + CARD_TTL_MS).toISOString(),
    });
    // Earlier turns' cards already point at their saved reply; this turn's don't yet.
    const older = (await findPendingInConversation(userId, conversationId))
      .filter((a) => a._id !== row._id && a.messageId && targetOf(a) === target)
      .map((a) => a._id);
    await expireActions(userId, older, "Replaced by a newer card.");
    onAction(toClient(row));
    return row;
  },
  async update(card, { params, preview }) {
    const row = await updatePendingAction(userId, card._id, { params, preview });
    if (!row) throw new ActionError("That card was already decided.");
    onAction(toClient(row));
    return row;
  },
});

/** What a propose tool returns to the model. */
export const proposalReply = (card) => ({
  proposed: true,
  card_id: card._id,
  summary: describeAction(card.type, card.preview),
  note: "Waiting for the user to approve on the card. Do not say it is done.",
});

// ─── Approve / reject ───────────────────────────────────────────────────

const EXPIRED = "This card has expired.";

// The claim failed: answer with the card's real state.
const unclaimable = async (userId, id) => {
  let action = await findActionById(userId, id);
  if (!action) return new DecisionError(404, "Card not found.");
  if (action.status === "pending" && !action.decidedAt && new Date(action.expiresAt) <= new Date()) {
    await expireActions(userId, [id], "Expired after 24 hours without a decision.");
    action = await findActionById(userId, id);
  }
  if (action.status === "expired") return new DecisionError(410, EXPIRED, toClient(action));
  return new DecisionError(409, "This card was already decided.", toClient(action));
};

/**
 * Marks the card as being decided, so it can run only once. Throws
 * DecisionError 404 (missing or not yours), 409 (already decided) or 410 (expired).
 */
export const claimForDecision = async (userId, id) => {
  await expireStaleActions(userId);
  const claimed = await claimAction(userId, id);
  if (!claimed) throw await unclaimable(userId, id);
  return claimed;
};

/** Runs a claimed card once (no retry) and records Done or Failed. @returns the final row */
export const executeClaimed = async (userId, action) => {
  let status = "executed";
  let result;
  try {
    result = await ACTIONS[action.type].execute(userId, action.params);
  } catch (err) {
    if (!(err instanceof ActionError)) console.error(`Action ${action._id} (${action.type}) failed:`, err);
    status = "failed";
    result = { reason: err instanceof ActionError ? err.message : UNEXPECTED_FAILURE };
  }
  return (await finishAction(userId, action._id, status, result)) ?? (await findActionById(userId, action._id));
};

export const rejectClaimed = async (userId, action) =>
  (await finishAction(userId, action._id, "rejected", null)) ?? (await findActionById(userId, action._id));
