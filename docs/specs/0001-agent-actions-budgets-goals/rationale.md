# 0001. Rationale: approved agent actions for budgets, goals and fraud review

Build spec: [index.md](index.md).

## Context

The assistant today is read only. In tools mode (`services/chatAgent.js`) the model calls seven read only tools over the user's transactions and answers with "Show your work" evidence. It cannot change anything. The app also has no budgets or savings goals, so the most natural follow up to "you spent ₹7,200 on food" has nowhere to go.

Letting an LLM change data brings three forces into play. **Trust**: a 27B model on Groq will sometimes pick the wrong tool or the wrong amount, and in finance a silent wrong change is worse than no feature. **Injection**: transaction text (merchant names from Plaid or demo data) reaches the prompt, so model output cannot be treated as the user's intent. **Evaluation**: this is a final year project judged by examiners, so the behaviour must be measurable the way the chat eval and the fraud eval already are, not just demoed.

The existing constraints still hold: auth is the app's own JWT with the service role key, so every query must filter by `user_id` explicitly. The chat streams over SSE with a fixed event order the frontend depends on. Dates are IST calendar days. There is no migration tooling (the schema is applied by hand).

Leaving this undecided means either no agent capability at all, or one bolted on without an approval step, audit trail or eval.

## Options considered

### Option 1: Executing tools with a confirmation question in text

The model gets tools that change data directly, and the prompt tells it to ask "Shall I go ahead?" and call the tool only after a "yes".

**Pros**:
- Fewest moving parts: no new table for proposals, no new endpoints.

**Cons**:
- Approval is a prompt rule, not a guarantee. A misread "yes", or an injected instruction, executes for real.
- Nothing to audit or measure beyond the chat text.

### Option 2: Propose tools plus a server action ledger (chosen)

The model can only call propose tools, which validate and store a `pending` row in `agent_actions`. The user approves on a card, and the server executes through shared executors that the manual page routes also use.

**Pros**:
- Approval is enforced by code: the model has no path that executes.
- One executor path for chat and page. A full audit log, the approval rate, and a dry run sink for the eval.

**Cons**:
- A new table, three new endpoints, and a larger SSE contract.
- Approval is a second request, so stale cards need validating again and an expiry.

### Option 3: Structured JSON action block in the reply text

The model writes a fenced JSON action in its answer, the server parses it out and renders a card.

**Pros**:
- No tool schema changes, and it works with any model.

**Cons**:
- Parsing free text output is brittle (bad JSON, the block appears mid stream, partial blocks while tokens arrive), and it bypasses the tool calling path the project already tuned.

## Rationale

Trust and injection rule out Option 1: in a finance app the approval step has to be something the model cannot talk its way around, and only Option 2 makes execution unreachable from model output. Option 3 gives the same safety as Option 2, but swaps the project's working tool calling loop (streamed tool deltas, retry on `tool_use_failed`, evidence per tool) for text parsing that breaks mid stream.

Option 2 also answers the evaluation force: proposals are tool calls, so `evalChat.js` can score the action type and parameters with a dry run sink and prove nothing executes, in the same style as the existing eval. The cost (a table, endpoints, the SSE event) is ordinary CRUD on the stack already in use, with no new infrastructure.

Choices made inside this option:
- **Grouped propose tools (4) over one per type (7) or one generic tool**: keeps the total at 13 for a 27B model while each schema stays specific enough to validate. The runner up is one generic tool, if the eval shows confusion.
- **Claim by `decided_at` rather than an `approved` or `executing` status**: gives exactly once execution with one atomic `update ... returning`, and keeps the confirmed status set. The runner up is a Postgres function that claims and executes, but the executors live in JS.
- **Lazy expiry over a scheduled job**: no cron infrastructure; the state is corrected whenever it is read. The runner up is a `pg_cron` job.
- **Contribution RPC with a row lock**: "saved never below ₹0" is a money invariant and two concurrent withdrawals could break a check done in JS. The runner up is a JS check, accepting the race.
- **Follow up from server gathered figures with no tools**: the text stays grounded and the turn can't chain into another proposal. The runner up is a full `runChat` turn.
- **Server built previews on cards**: the card shows what will actually run, not what the model says will run, which matters under injection.
