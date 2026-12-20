# 0001. Approved agent actions for budgets, goals and fraud review

**Date**: 2026-12-20
**Status**: In Progress

## Summary

The assistant stops being only a question answerer. When you ask it to change something ("Set a ₹5,000 food budget", "Help me save ₹50,000 by June", "Mark that Amazon charge as fraud"), it proposes the change as a card in the chat, and nothing happens until you press Approve. This also adds budgets and savings goals, which the app did not have, plus a Budgets & Goals page where you can manage them by hand. Every budget and goal change, from the chat or the page, and every fraud review made through the chat, goes through one shared piece of server code and is logged, so the rules are the same everywhere and the approval rate can be measured.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Requirements

**User stories**:
- As a user, I want to tell the assistant to set or change a budget or goal so that I don't have to find a form.
- As a user, I want to see exactly what the assistant will change and approve it first so that it never acts behind my back.
- As a user, I want to ask how I'm doing against my budgets and goals and get real numbers I can check.
- As a user, I want a page where I can see, create, change and delete my budgets and goals without the chat.

**Acceptance criteria**:
- **AC-1**: "Set a ₹5,000 food budget" produces a pending card in the reply showing the action (Food, ₹5,000 per month, the current amount if one exists, and spent so far this month). No budget, goal, contribution or transaction changes until the card is approved.
- **AC-2**: Approving a card executes exactly the proposed change, turns the card to "Done" with the outcome, and streams a short follow up assistant message built from fresh figures (for example spent so far against the new budget). The follow up is saved in the conversation.
- **AC-3**: Rejecting a card marks it "Rejected", changes no data and makes no LLM call. On the next turn the model sees in its history that the user rejected it.
- **AC-4**: Budgets are monthly (IST calendar month). There is at most one budget per category plus one overall budget per user. Setting an existing one changes its amount. A budget category must be one of the user's own debit categories (case insensitive). Otherwise the propose tool returns `{error}` to the model and no card is created. Overall spending means all debits in the month.
- **AC-5**: A goal has a name (unique per user, case insensitive), a target above ₹0 and a deadline that must be in the future when set. "By June" resolves to the last day of the next June on or after today (on 2026-12-20, that is 2027-06-30). Goals can be created, updated (name, target, deadline) and deleted. Deleting a goal deletes its contributions.
- **AC-6**: Money can be added to or withdrawn from a goal (a withdrawal is a negative contribution). A goal's saved total never goes below ₹0. "Reached" (saved ≥ target) and "Missed" (deadline passed, saved < target) are derived and never stored.
- **AC-7**: "Mark that ₹12,000 Amazon charge as fraud" (or "it's fine, dismiss it") proposes a fraud review card for an open fraud alert (`fraud_reasons` set, `fraud_review` null), identified by the transaction id from `list_transactions`. A transaction that is not an alert, or one already reviewed, gets `{error}` and no card. The card shows the date, merchant, amount and reasons. Approving applies the review through the same `reviewFraudAlert` path as the Fraud Detection page.
- **AC-8**: "How am I doing on my food budget?" and "Am I on track for my bike goal?" are answered through the read only tools `budget_status` and `goal_status`, with "Show your work" evidence whose figures open the transactions behind the spent amount.
- **AC-9**: The assistant proposes an action only when the user asks for a change. A plain question ("How much did I spend on food?") produces no card.
- **AC-10**: One card per action, each approved or rejected on its own. One reply holds at most 5 cards. A sixth proposal returns `{error}` to the model. Proposing the same type and target twice in one turn updates the earlier card in place (same id) instead of adding a second one. A new card for a target that already has a pending card from an earlier turn in the same conversation marks the older card Expired ("replaced by a newer card"), so two conflicting cards can never both be approved.
- **AC-11**: A card can be decided only once. A double click or two tabs approving the same card executes the action exactly once. The second request gets "already decided".
- **AC-12**: A pending card expires 24 hours after it was created. It shows "Expired" and cannot be approved or rejected.
- **AC-13**: If an approved action fails while running (for example the goal was deleted on the page in the meantime, or a withdrawal would take saved below ₹0), the card shows "Failed" with a plain reason. There is no retry and no follow up LLM call.
- **AC-14**: If the follow up LLM call fails after a successful action, the server writes a plain sentence from the same figures instead (for example "Done. Food budget is ₹5,000/month; ₹3,120 spent so far."). The action stays executed.
- **AC-15**: The follow up is written in the language of the turn that proposed the action (the voice language stored on the card when it was proposed, else the language the user wrote in), with ₹ digits. This holds after a page reload.
- **AC-16**: Reopening a conversation shows every card under its reply with its current status (pending, done, rejected, failed, expired).
- **AC-17**: A Budgets & Goals page shows this month's budgets (spent, amount, a progress bar, a "near" state at 80% and an "over" state at 100%) and every goal (saved, target, deadline, ₹ needed per month, Reached or Missed badge). The overall budget is labelled "Overall spending" and listed first. The user can create, change and delete budgets and goals there (at most 20 goals; a 21st returns 422), and add or withdraw goal money. The page uses the same validation as the chat, and each change is logged with `origin = manual`.
- **AC-18**: Every new route requires a signed in user, and the user id comes only from the token. Approving, rejecting or changing another user's action, budget, goal or contribution returns 404. The model has no tool that executes a change.
- **AC-19**: `evalChat.js` reports, for new action questions, whether the right action type was proposed with the right parameters. It also reports how often plain read questions wrongly produce a card, and confirms that no budget, goal or contribution changed during the run.

## Decision

**Chosen option**: Option 2: Propose tools plus a server side action ledger (`agent_actions`) with human approval.

The model can only *propose*, through four propose tools that validate and store a pending row. Execution happens only in shared server executors, reached through the approve endpoint or the manual page routes, and every change is recorded in `agent_actions`.

## Feature design

**Data model sketch** (target; one migration added to `backend-node/src/supabase/schema.sql` as a new numbered section, plus a commented migration block at the bottom, matching the file's convention):

| Table | Columns | Constraints and relationships |
|---|---|---|
| `budgets` | `id` uuid PK default `gen_random_uuid()` · `user_id` uuid not null FK users (on delete cascade) · `category` text null (null = overall spending) · `amount` numeric(14,2) not null · `created_at`, `updated_at` timestamptz not null default now() | `check (amount > 0 and amount <= 10000000)` · `unique nulls not distinct (user_id, category)` · users 1:N budgets |
| `goals` | `id` uuid PK · `user_id` uuid not null FK users (cascade) · `name` text not null · `target_amount` numeric(14,2) not null · `deadline` date not null · `created_at`, `updated_at` | `check (char_length(name) between 1 and 60)` · `check (target_amount > 0 and target_amount <= 10000000)` · unique index on `(user_id, lower(name))` · users 1:N goals |
| `goal_contributions` | `id` uuid PK · `goal_id` uuid not null FK goals (on delete cascade) · `user_id` uuid not null FK users (cascade) · `amount` numeric(14,2) not null · `note` text null · `created_at` | `check (amount <> 0 and abs(amount) <= 10000000)` · index `(goal_id)` · goals 1:N contributions |
| `agent_actions` | `id` uuid PK · `user_id` uuid not null FK users (cascade) · `origin` text not null · `conversation_id` uuid null FK conversations (cascade) · `message_id` uuid null FK messages (on delete set null) · `language` text null (the voice language of the proposing turn, agent rows only) · `type` text not null · `params` jsonb not null · `preview` jsonb not null · `status` text not null · `result` jsonb null · `created_at` timestamptz not null default now() · `expires_at` timestamptz null · `decided_at` timestamptz null | `check (origin in ('agent','manual'))` · `check (origin = 'manual' or conversation_id is not null)` · `check (type in ('budget_set','budget_delete','goal_create','goal_update','goal_delete','goal_contribute','fraud_review'))` · `check (status in ('pending','executed','failed','rejected','expired'))` · index `(conversation_id, created_at)` · index `(user_id, created_at desc)` |

- New RPC `add_goal_contribution(p_user_id, p_goal_id, p_amount, p_note)`: locks the goal row (`select ... for update`, scoped by `user_id`), rejects the call if the goal is missing or if `SUM(amount) + p_amount < 0`, inserts the row and returns the new saved total. This keeps the "never below ₹0" rule safe under concurrent requests.
- Enable RLS on the four tables, like the existing ones (defence in depth; the backend uses the service role key).
- Derived, never stored: goal `saved` (SUM of contributions), goal state `active | reached | missed`, budget `spent`.

**State transitions** (`agent_actions.status`):
- Agent rows: `pending` → `executed` | `failed` | `rejected` | `expired`. Only `pending` rows move, and each moves once.
- Manual rows: inserted directly as `executed` or `failed`, with `expires_at` null.
- Claim step (prevents double execution without a new state): approve and reject first run `update agent_actions set decided_at = now() where id = $1 and user_id = $2 and status = 'pending' and decided_at is null and expires_at > now() returning *`. No row returned → reload it (scoped by `user_id`) and answer with its real state: missing → 404; `expires_at` passed → set `status = 'expired'` (`where id = $1 and status = 'pending' and decided_at is null`) and answer 410; otherwise "already decided" 409. Then execute and write the final `status` and `result`. A claimed action is never retried.
- Lazy cleanup, run by `expireStaleActions(userId)` before any read of actions (conversation load, history, approve, reject), no scheduler. Every update filters on `status = 'pending'`:
  - `expires_at <= now()` and `decided_at is null` → `expired`.
  - `message_id is null` and `created_at < now() − 5 minutes` → `expired` with reason "The reply was not saved" (an orphan from a failed save).
  - `decided_at < now() − 2 minutes` → `failed` with reason "Interrupted, nothing was confirmed. Ask again." (the process died between claim and finish).
- Replacement: when a new agent card is stored for a target that has an older `pending`, unclaimed card in the same conversation from an earlier turn, the older card becomes `expired` with reason "Replaced by a newer card".

**Action catalogue** (`services/actions/`, one executor module shared by chat and page):

| Type | Params (validated, stored) | Preview on the card | Execute |
|---|---|---|---|
| `budget_set` | `category` (string, matched case insensitively to the user's debit categories and stored in the canonical spelling) or `null` for overall · `amount` | category label, current amount or "new", new amount, spent this month | upsert on `(user_id, category)` |
| `budget_delete` | `budget_id` (resolved from category at propose time) | category, amount | delete where id and user_id |
| `goal_create` | `name`, `target_amount`, `deadline` (YYYY-MM-DD) | name, target, deadline, needed per month | insert |
| `goal_update` | `goal_id` (resolved from name), any of `name`, `target_amount`, `deadline` | each changed field before → after | update where id and user_id |
| `goal_delete` | `goal_id` | name, saved, target | delete (contributions cascade) |
| `goal_contribute` | `goal_id`, `amount` (negative = withdraw), `note` optional | name, saved before → after, target | `add_goal_contribution` RPC |
| `fraud_review` | `transaction_id`, `review` (`confirmed` or `dismissed`) | date, merchant, amount, reasons | `reviewFraudAlert(userId, id, review)`, only if still `fraud_reasons is not null and fraud_review is null`; a `null` return → failed |

Each type has `validate(userId, rawArgs) → {params, preview}` (throws `ActionError` with a message the model or user can read) and `execute(userId, params) → result`. `execute` validates again against the current state, because a card may be approved hours later. `fraud_review` is agent only; the manual routes accept only budget and goal types.

`ActionError` reasons (shown on Failed cards and returned to the model as `{error}`), plain and fixed:
- "This budget no longer exists." · "This goal no longer exists." (a stored id is not found; recreating one by the same name does not revive an old card)
- "That would take the goal below ₹0 (₹X saved)." · "A goal named X already exists." · "You can have at most 20 goals."
- "X isn't one of your spending categories. Yours are: …" · "The deadline must be after today and within 10 years." · "Amount must be between ₹1 and ₹1,00,00,000."
- "That transaction isn't a fraud alert." · "This alert was already reviewed." · "That transaction no longer exists."
- "One reply can propose at most 5 changes."

**Chat tools** (added to `utils/financeTools.js`; tools mode only, never in rag mode). Each has `TOOL_STATUS` and `TOOL_TITLE` labels:
- Read only: `budget_status { month?: "YYYY-MM" }` → per budget `{category, amount, spent, remaining, pct, state: under|near|over}`, overall first labelled "Overall spending" (default: the current IST month; a month after the current one returns `{error}`; no budgets returns `{budgets: [], note: "No budgets set"}`). `goal_status { name?: string }` → per goal `{name, target, saved, remaining, deadline, months_left, needed_per_month, state}`. Both return `{ result, evidence }` like the existing tools. Budget figures carry a `query` for `GET /api/transactions/evidence` (type debit, that category, that month).
- Propose: `propose_budget { action: "set"|"delete", category: string|null, amount?: number }`, `propose_goal { action: "create"|"update"|"delete", name: string, new_name?, target_amount?, deadline? }`, `propose_goal_contribution { name, amount }`, `propose_fraud_review { transaction_id, review }`. Handlers call `ctx.proposeAction({type, rawArgs})`, which runs `validate` and then the sink, and return to the model `{ proposed: true, card_id, summary, note: "Waiting for the user to approve on the card. Do not say it is done." }` or `{ error }`.
- `list_transactions` (and `search_transactions`) rows gain `id` and `alert: "open"|"confirmed"|"dismissed"|null` (from `fraud_reasons` and `fraud_review`), so the model can pass the id of an open alert to `propose_fraud_review`.
- `runTool` gets a fourth argument `ctx` (`{ proposeAction }`). Read tools ignore it. When no sink is given, propose tools return `{error: "Actions are not available here"}`.

**Proposal sink** (`runChat` gains a `proposeAction` callback):
- `createTurnProposals(store)` in `services/actions/` holds one turn's proposals and owns the cap of 5 and the merge rule (same `type` and same target, meaning category, `goal_id`, or `transaction_id`: update that card's params and preview, keep its id). It runs proposals one after another through a promise chain, because `chatAgent.js` runs a round's tool calls in parallel (`Promise.all`), so the cap and merge never race.
- Chat controller: uses it with a DB store that inserts the `agent_actions` row (`origin agent`, `status pending`, `expires_at now() + 24h`, `conversation_id`, `language`), applies the replacement rule for older pending cards, and sends `{action}` over SSE (again with the same id on a merge).
- `evalChat.js`: uses it with an in memory store, so the cap and merge are exercised and nothing is written. Proposals are scored from the `toolCalls` that `runChat` already returns (`propose_*` entries with `result.proposed`).
- After the assistant message is saved, `update agent_actions set message_id = <saved _id> where id in (<this turn's ids>)` (`addMessage` already returns the row with `_id`). If saving the reply fails, the controller marks this turn's cards `expired` with reason "The reply was not saved"; the 5 minute orphan rule covers a crash.

**Prompt rules** (added to `toolsSystemPrompt` in `aiService.js`):
- Use the propose tools only when the user asks to create, change, remove, add money to, or review something. Never for questions.
- After proposing, say it is waiting for approval on the card. Never claim it is done.
- Deadlines: a month alone means its last day, in the next occurrence on or after today. "In 6 months" means today plus 6 months.
- Budget categories: the exact debit category names listed in DATA AVAILABLE, or `null` for overall.
- The DATA AVAILABLE block also lists the user's goal names and budget categories (from one small query in `getDataOverview`), so the model can refer to them by name.

**SSE contract** (change both sides together; the existing events are unchanged):
- `POST /api/chat`: `{conversationId}` → `{status}`* → `{token}`* with `{action}`* sent as each proposal is stored → `{evidence}` → `{done}` → `{saved, messageId}`; `{error}` on failure. The client creates the assistant placeholder on the first `{status}`, `{token}` or `{action}`, upserts cards by `_id` into it, renders cards below the text, and sets the placeholder's id from `{saved}.messageId`.
- `POST /api/actions/:id/approve`: ownership and the claim run **before** the stream opens, so 404 (missing or not yours), 409 (already decided) and 410 (expired) are plain JSON HTTP errors carrying the current `action`. After a successful claim: `{action}` (Done or Failed) → `{token}`* (follow up, only when executed) → `{done}` → `{saved, messageId}`; a Failed card sends `{action}` → `{done}` only. `{error}` on an unexpected failure.
- The execute step and the saving of the follow up (or its template) complete even if the browser disconnects: the route keeps going and only skips writes to a closed stream.

**Follow up** (`services/actions/followUp.js`): after a successful execute, the server gathers fresh figures (`budget_status` for budget types, `goal_status` for goal types, the reviewed alert for `fraud_review`). It then makes one `streamCompletion` call with no tools, `max_tokens` 150, using a short system prompt (one or two sentences, use only these figures, the language rules from `languageRules(agent_actions.language)`; with no stored language, it is given the text of the user message just before the card's reply and replies in that message's language). It streams the tokens and saves the result as an assistant message in the action's conversation. On any LLM error it streams and saves `templateFollowUp(action, figures)` instead.

**Loading actions**: `findConversationById` in `models/Conversations.js` calls `expireStaleActions(userId)` and then batch loads `agent_actions` by the conversation's message ids, attaching `actions` (oldest first) to each message in `messageFromRow` shape. The GET route and the chat history both use it.

**History** (`chatController.js`): `recentHistory` becomes the last 6 rows. Consecutive assistant rows (a reply plus its follow up) are merged into one assistant turn, so the model never sees two assistant turns in a row. After each assistant turn's text, one line per linked card is appended. This text goes to the model only and is never stored:
- pending: `[Card: set Food budget ₹5,000/month, WAITING for the user's approval]`
- executed: `[Card: …, APPROVED and done]`
- failed: `[Card: …, approved but FAILED: <reason>]`
- rejected: `[Card: …, user REJECTED it]`
- expired: `[Card: …, EXPIRED without a decision]`

**API surface** (all `protect`; ids that are not UUIDs return 404 like `fraudRoutes.js`):

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/chat` | POST | unchanged | SSE as above, plus `{action}` | bearer | unchanged |
| `/api/conversations/:id` | GET | unchanged | each message gains `actions: AgentAction[]` (after the lazy expiry) | bearer | 404 |
| `/api/actions/:id/approve` | POST | none | SSE: `{action}`, `{token}`*, `{done}`, `{saved, messageId}` | bearer | JSON before the stream: 404 not yours or missing · 409 already decided · 410 expired (each with the current `action`) |
| `/api/actions/:id/reject` | POST | none | `AgentAction` with status `rejected` | bearer | 404 · 409 already decided · 410 expired |
| `/api/budgets` | GET | `month?` YYYY-MM (default current IST month) | `{month, categories: string[], budgets: [{_id, category, amount, spent, remaining, pct, state}]}` | bearer | 400 bad month |
| `/api/budgets` | PUT | `category: string\|null`, `amount: number` | budget (as in GET) | bearer | 422 unknown category or bad amount |
| `/api/budgets/:id` | DELETE | none | `{deleted: true}` | bearer | 404 |
| `/api/goals` | GET | none | `{goals: [{_id, name, targetAmount, deadline, saved, remaining, monthsLeft, neededPerMonth, state}]}` | bearer | none |
| `/api/goals` | POST | `name`, `targetAmount`, `deadline` | goal | bearer | 409 duplicate name · 422 invalid or 20 goals reached |
| `/api/goals/:id` | PATCH | any of `name`, `targetAmount`, `deadline` | goal | bearer | 404 · 409 · 422 |
| `/api/goals/:id` | DELETE | none | `{deleted: true}` | bearer | 404 |
| `/api/goals/:id/contributions` | POST | `amount` (≠ 0), `note?` | goal (with the new saved total) | bearer | 404 · 422 below ₹0 |

The manual routes (PUT, POST, PATCH, DELETE on budgets and goals) call `runAction(userId, {type, rawArgs, origin: "manual"})`, which runs `validate` and `execute` and inserts an `agent_actions` row with `origin manual` and status `executed` or `failed`. Lists are small (budgets are bounded by category count, goals capped at 20), so they are not paginated.

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| budget card / `budget_status` | valid categories | distinct debit categories of the user over all time (`transaction_stats` with open `from`/`to`, as `getDataOverview` calls it, `group_by category`, type debit), compared case insensitively |
| budget card / `budget_status` | spent this month | `transaction_stats(user, first day of the IST month, last day of the IST month, 'none', 'debit', category)`; overall passes `category null`, so it counts all debits, including categories with their own budget |
| budget | remaining, pct | `remaining = amount − spent` (negative when over); `pct = spent / amount × 100`, not rounded (rounded only for display) |
| budget state | `under` / `near` / `over` | derived in this order: pct ≥ 100 → over; else pct ≥ 80 → near; else under (constant `BUDGET_NEAR_PCT = 80`) |
| budget list | label and order | `category null` shows as "Overall spending" and sorts first; the rest by category name |
| budget card | current amount | `budgets.amount` at propose time, read again at execute |
| goal card / `goal_status` | saved | `SUM(goal_contributions.amount)` for the goal |
| goal | months_left | IST calendar months from the current month to the deadline month, inclusive (a deadline later this month gives 1); 0 when the deadline has passed |
| goal | needed_per_month | `ceil(max(target − saved, 0) / months_left)` in whole rupees; `null` when `months_left` is 0 (missed) or the goal is reached |
| goal | state | derived: saved ≥ target → reached; deadline < today (IST) → missed; else active |
| goal propose | goal_id | resolved from `name` (case insensitive, scoped to the user) at propose time; missing → `{error}` listing the user's goal names |
| goal propose | deadline | model argument (YYYY-MM-DD) per the prompt's deadline rule; the server checks it is after today (IST) and at most 10 years ahead |
| fraud card | transaction_id | `id` from a prior `list_transactions` / `search_transactions` result (rows with `alert: "open"`); the server checks the user owns it, `fraud_reasons is not null` and `fraud_review is null`, at propose and again at execute |
| fraud card | date, merchant, amount, reasons | the `transactions` row (`fraud_reasons[].text`) |
| any card | expires_at | `created_at + 24 h` |
| follow up | language | `agent_actions.language`, stored at propose time from the chat request's validated `language`; when null, the text of the user message before the card's reply |
| follow up | figures | `budget_status` / `goal_status` handlers run by the server after execute |
| "today", "this month" | IST date | `Asia/Kolkata`, same helpers as the tools (`istDay` and similar in `toolArgs.js`) |

**Key invariants**:
- The model never changes data. Only `execute` changes it, and it is reached only from the approve route (an agent row) or a manual route.
- Every query and RPC filters by `user_id` from the token.
- One budget per `(user_id, category)` with null meaning overall. Goal names are unique per user, case insensitive. At most 20 goals per user.
- A goal's saved total is never below ₹0 (enforced in the RPC under a row lock).
- An agent action executes at most once (the claim update), and a claimed action is never retried.
- At most 5 agent actions per chat turn. Per target and conversation, at most one card is pending and unclaimed.
- Every budget and goal change (chat or page) and every chat fraud review has an `agent_actions` row. Fraud reviews made on the Fraud Detection page are not logged here (out of scope). `agent_actions` rows are never deleted by a goal or budget delete (`params` may then hold an id that no longer exists; that is expected for a log).

**Security model**:
- Ownership only. There are no roles. A user reads and acts only on their own rows, and any other id returns 404 (not 403, so ids are not revealed).
- Prompt injection (for example a merchant name telling the model to "delete all goals") can at most create a pending card, which the human must approve. Cards always show the server built preview, never model text, as the description of the change.
- `params` are always the server validated shape, and `execute` validates again. Raw model arguments are never executed.
- No new PII. Amounts are the user's own finance data, same sensitivity as `transactions`.

**Configuration required**: none. No new env vars. Uses the existing `GROQ_API_KEY` and `GROQ_MODEL`.

**Frontend**:
- `types/chat.ts`: `AgentAction { _id, type, status, preview, result?, createdAt, expiresAt }` and `Message.actions?: AgentAction[]`.
- `components/assistant/ActionCard.tsx`: renders the preview by type, with Approve and Reject buttons while pending, and the Done, Failed (with reason), Rejected or Expired state. The buttons are disabled while a request is in flight.
- `app/(root)/ai-assistant/page.tsx`: handles `{action}` as in the SSE contract (the placeholder exists from the first event; upsert by `_id`). Factor the SSE reader into a shared helper used by chat and approve. Approve handles the JSON 404/409/410 by replacing the card with the returned `action`. The approve stream appends the follow up as a new assistant message.
- `app/(root)/budgets/page.tsx` (`PageShell`), plus `components/budgets/BudgetCard.tsx`, `GoalCard.tsx` and their forms, and `lib/useBudgets.ts`. Money via `fmt` / `fmtCompact`, theme tokens only.
- `components/Sidebar.tsx`: a "Budgets & Goals" item. `proxy.ts` matcher: add `/budgets/:path*`.

**Critical test scenarios**:
- Happy path: "Set a ₹5,000 food budget" → card → approve → budget row exists, card Done, follow up mentions ₹5,000 and the spent amount, reload still shows Done. Verifies **AC-1**, **AC-2**, **AC-16**.
- Concurrency: two approve requests for one card at the same moment → one `executed`, one 409, a single budget row. Verifies **AC-11**.
- Parallel proposals: the model calls `propose_budget` six times in one round → 5 cards, the sixth gets `{error}`; two calls for Food in that round → one card. Verifies **AC-10**.
- Interrupted claim: set `decided_at` 3 minutes ago on a pending card → reload shows Failed "Interrupted". Verifies **AC-11**, **AC-13**.
- Stale card: propose a withdrawal of ₹3,000 from a goal holding ₹5,000, withdraw ₹4,000 on the page, then approve → Failed "would take the goal below ₹0", saved stays ₹1,000. Verifies **AC-6**, **AC-13**.
- Expiry: set `expires_at` in the past → the card shows Expired, approve returns Expired, no change. Verifies **AC-12**.
- Auth: user B calls approve, reject or DELETE with user A's ids → 404 and nothing changes. Verifies **AC-18**.
- Fallback: with an invalid Groq model set during the follow up, approve still executes and the template sentence is saved. Verifies **AC-14**.
- Eval: "How much did I spend on food last month?" → no proposal. "Save ₹50,000 by June for a bike" → `goal_create {name ≈ bike, target_amount 50000, deadline 2027-06-30}`. Verifies **AC-9**, **AC-5**, **AC-19**.

## Build plan

No build approach is recorded for this project, so this assumes **Tracer Bullet**: first one thin thread from chat to database to card to follow up, then thicken it.

1. Migration: the four tables, constraints, indexes, the `add_goal_contribution` RPC and RLS, added to `schema.sql` (new section plus a commented migration block for existing DBs). Satisfies **AC-4**, **AC-5**, **AC-6**, **AC-11**.
2. Thin thread for `budget_set` only. `services/actions/` (registry, `ActionError`, `validate`/`execute` for `budget_set`, the claim update, `createTurnProposals` with the DB store), `budget_status` read helper, `propose_budget` tool with `ctx` in `runTool`, the `proposeAction` sink in `runChat` and `chatController` (`{action}` event, `message_id` link, `{saved, messageId}`), the prompt rules, `POST /api/actions/:id/approve` (claim before the stream, then SSE) and `/reject`, actions loaded in `findConversationById`, and `ActionCard` with the page handling. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-9**, **AC-11**, **AC-16**, **AC-18**.
3. Follow up and its edges: `followUp.js` with the stored language and the template fallback, completing when the client disconnects; history (6 rows, merged assistant turns, a line per card status); `expireStaleActions` (expiry, orphans, interrupted claims); the failure reason list. Satisfies **AC-2**, **AC-3**, **AC-12**, **AC-13**, **AC-14**, **AC-15**.
4. Remaining budget and goal types: `budget_delete`, `goal_create`, `goal_update`, `goal_delete`, `goal_contribute` (RPC), the `propose_goal` and `propose_goal_contribution` tools, goal names in DATA AVAILABLE, the deadline rule, the cap and merge (serialized) and the replacement of older pending cards. Satisfies **AC-4**, **AC-5**, **AC-6**, **AC-10**.
5. Read tools: `budget_status` and `goal_status` with evidence and labels, plus calls for both in `EXTRA` in `checkEvidence.js`. Run `checkEvidence.js`. Satisfies **AC-8**.
6. Budgets & Goals page: the REST routes using `runAction(origin manual)`, `useBudgets`, the cards and forms, the sidebar item and the `proxy.ts` matcher. Satisfies **AC-17**, **AC-18**.
7. Fraud review action: `id` and `alert` on `list_transactions` / `search_transactions` rows, `fraud_review` validate/execute through `reviewFraudAlert` (open alerts only), `propose_fraud_review`, and its card layout. Satisfies **AC-7**.
8. Eval: action cases in `eval/questions.json` (`expect.action: {type, params}` matched on key fields, with `expect.noAction` on existing read questions), `createTurnProposals` with an in memory store in `evalChat.js`, scoring from the returned `toolCalls`, a before and after count of budgets, goals and contributions, and the new metrics in `eval/results.md`. Run it in both modes (rag mode must propose nothing). Satisfies **AC-9**, **AC-19**.

## Consequences

**Positive**:
- The assistant can change things, and a human approves every change: a clear, demoable step from chatbot to agent.
- One executor path for chat and page, so the rules can't drift, and `agent_actions` gives an audit log and a measurable approval rate.
- Budgets and goals fill a real gap, and the read tools reuse "Show your work".

**Negative / tradeoffs**:
- Six new tools (13 in total) for a 27B model raises the risk of wrong tool picks. The eval is the guard. If accuracy drops, merge the propose tools before changing models.
- One more Groq call per approval (the follow up).
- No budget history: past months are judged against today's amount.
- The SSE contract grows, so `page.tsx` and the controllers must change together.
- Lazy expiry means a stale `pending` row can sit in the DB until something reads it (harmless, but raw SQL counts must account for it).

**Neutral**:
- A schema migration must be applied by hand in the Supabase SQL editor before the backend runs.
- `runTool` and `runChat` gain an optional `ctx` / `proposeAction`. Existing callers keep working.
- Fraud reviews made on the Fraud Detection page stay outside `agent_actions`.

## Follow-up

- [ ] After building, run `/sync` so the root `AGENTS.md` records the new tables, the action flow, the extended SSE contract and the "adding an action type" recipe, and `frontend/AGENTS.md` records the Budgets & Goals page.
- [ ] Watch the eval's tool pick accuracy after step 4. If wrong picks rise, consider a single `propose_change` tool, or let only the read tools in until the user asks for a change.
- [ ] Later: budget alerts (a notification at 80% and 100%) and an "Approve all" button were left out on purpose.
