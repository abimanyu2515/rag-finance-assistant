# Agent actions

## Overview

Every change to budgets and goals, and every fraud review asked for in the chat, goes through this folder. The chat model can only propose a change, which is stored as a pending card in `agent_actions`. It runs when the user approves the card. The Budgets & Goals page uses the same validation and executors directly, logged with `origin` `manual`.

## Key files

| File | Owns |
|---|---|
| `catalogue.js` | `ACTIONS`: per type `validate`, `execute`, `target`, `describe`. All limits and error texts |
| `ledger.js` | `runAction` (page), `createTurnProposals` (chat cards), `claimForDecision`, `executeClaimed`, `rejectClaimed` |
| `status.js` | Budget and goal figures, shared by chat tools, routes, cards and the follow up |
| `followUp.js` | The short message after an approved card: one LLM call, with a plain sentence as fallback |
| `history.js` | Chat history for the model (last 6 rows), with one line per card giving its status |
| `errors.js` | `ActionError` (message is shown to the user as is), `DecisionError` (404, 409, 410) |
| `../../models/AgentActions.js` | The `agent_actions` table, the claim update, lazy expiry |
| `../../routes/budgetRoutes.js`, `../../controllers/actionController.js` | `/api/budgets`, `/api/goals`, `/api/actions/:id/approve` and `/reject` |

## Conventions

- Never give the model a tool that changes data. `propose_*` tools (in `utils/financeTools.js`) only store a card.
- Only this folder calls the write functions in `models/Budgets.js` and `models/Goals.js`.
- `execute` checks everything again, because a card can be approved up to 24 hours after it was proposed.
- `params` is the validated input and the only thing `execute` sees. `preview` is what the card shows, built on the server, never model text. `toClient` leaves `params` out.
- Throw `ActionError` for any reason the user should read. Any other error becomes a generic failure message.
- Saved totals, goal states and budget spending are worked out on read, never stored. Months and deadlines are India time.
- A card's claim happens before the approve stream opens, so 404, 409 and 410 are plain JSON. Approve then streams `{action}` → `{token}`* → `{done}` → `{saved, messageId}`; a failed card stops at `{done}`.
- The approved change still runs and the follow up is still saved if the browser disconnects.

Adding an action type: an entry in `ACTIONS` + the type in the `agent_actions` check constraint (`schema.sql`) + a `propose_*` tool with its labels in `financeTools.js` + `followUpFigures` and `templateFollowUp` in `followUp.js` + the type in `frontend/types/chat.ts` + its layout in `frontend/components/assistant/ActionCard.tsx` + a case in `eval/questions.json`.

## Gotchas

- `followUp.js` treats any type that doesn't start with `budget_` or `goal_` as a fraud review.
- `chatAgent.js` runs a round's tool calls in parallel, so `createTurnProposals` queues proposals. Keep the queue, or the cap of 5 cards and the merge rule will race.
- A new card expires an older pending card for the same `target` in that conversation.
- There is no scheduler. Old cards are expired by `expireStaleActions` when a conversation is opened or a card is decided, so raw SQL can still show stale `pending` rows.
- Goal money must go through the `add_goal_contribution` RPC. Its row lock is what keeps a goal from going below ₹0.
- `fraud_review` is chat only (`agentOnly`). Reviews made on the Fraud Detection page are not logged in `agent_actions`.
- `evalChat.js` uses `memoryProposalStore`, so the eval never writes cards.
- `MAX_GOALS` is also set in `frontend/types/budget.ts`. Change both.

## Related specs

- [0001 Agent actions, budgets and goals](../../../../docs/specs/0001-agent-actions-budgets-goals/index.md)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
