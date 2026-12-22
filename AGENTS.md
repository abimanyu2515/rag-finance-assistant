# AGENTS.md

This file provides guidance to AI coding agents (Claude Code, Codex, Cursor, and others) when working with code in this repository.

## Next.js version
This is Next.js 16.5 — APIs and conventions differ from older versions. Before writing Next.js code, read the relevant guide in node_modules/next/dist/docs/ (e.g. 01-app/02-guides/authentication-with-cache-components.md, 01-app/03-api-reference/). next dev rewrites the block in AGENTS.md; leave it in place.

## Project

Personal finance web app with a RAG chatbot over the user's own transactions. Two independent npm projects, no root workspace:

- `backend-node/` — Express 5 API (plain JS, ES modules)
- `frontend/` — Next.js 16 App Router, React 19, TypeScript, Tailwind v4, shadcn/ui

External services: Supabase (hosted Postgres + pgvector), Ollama (local, embeddings only), Groq API (LLM).

## Commands

Backend (`cd backend-node`):
- `npm run dev` — start with nodemon (port from `PORT`, normally 5000)
- `node src/scripts/ingest.js` — embed every transaction via Ollama and write the vector to `transactions.embedding`. Imports through the app embed on insert; this script is only a backfill for rows inserted by hand or imported while Ollama was down. Un-embedded rows are invisible to semantic search.

Frontend (`cd frontend`):
- `npm run dev` / `npm run build` / `npm run start`
- `npm run lint` — ESLint (the only static check in the repo)

`npm test` (in `backend-node`) runs the only unit tests, for the fraud detector, the cash flow engine and the AI guardrails. `node src/scripts/evalFraud.js [--sparkov eval/data/fraudTrain.csv]` (no DB, no LLM) measures its precision and recall and writes `eval/fraud-results.md`; run it after changing anything in `services/fraud/` or `demoData.js`, and if the tuning seeds prefer another threshold, update `THRESHOLD` in `detector.js`. Don't tune on the test seeds.

`node src/scripts/evalForecast.js` (no DB, no LLM) measures the cash flow forecast and writes `eval/forecast-results.md`; see [cashflow/AGENTS.md](backend-node/src/services/cashflow/AGENTS.md).

The chat has an eval instead of tests: `node src/scripts/evalChat.js --email <user> [--modes rag,tools] [--only 1,4]` (in `backend-node`) runs `eval/questions.json` through both chat modes against a user with `young_professional` demo data and writes `eval/results.md` (questions with a `language` field are passed as voice-language turns) (ground truth comes from calling the tools directly).

`node src/scripts/guardrailReport.js [--days 30]` (read-only, no LLM) counts guardrail events from `guardrail_events` and writes `eval/guardrail-report.md`. The chat eval's guardrail questions (kind `guardrail`) measure attacks stopped and false blocks; rerun them after changing `services/guardrails/policies.js` or the prompt rules.

`node src/scripts/checkEvidence.js --email <user>` (no LLM, read-only) checks that the transactions behind every "Show your work" figure add up to what the tools reported. Run it after changing a tool, `transaction_stats` or `findTransactionsByFilters`.

Ollama must be running with `nomic-embed-text` pulled (`ollama pull nomic-embed-text`). The chat LLM runs on Groq, so no local chat model is needed.

## Environment

`backend-node/.env`: `PORT`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `OLLAMA_URL`, `GROQ_API_KEY`. Optional `TRUST_PROXY` (Express `trust proxy` value, default `loopback`): the addresses allowed to set `X-Forwarded-For`; must include the Next.js server when it runs on another host, or sign-in rate limits treat all users as one IP. Optional chat: `GROQ_MODEL` (default `qwen/qwen3.8-27b`, must support tool calling), `CHAT_MODE` (`tools` default, `rag` = old baseline). Optional Plaid Sandbox: `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV` (default `sandbox`), `PLAID_TOKEN_KEY` (64 hex chars, AES-256-GCM key for stored access tokens), `USD_TO_INR` (default 83). Without the Plaid vars, `/api/plaid/*` returns 503 and the frontend hides bank actions. Optional voice: `SARVAM_API_KEY` (Sarvam AI speech to text + text to speech), plus `SARVAM_STT_MODEL` (default `saaras:v3`), `SARVAM_STT_MODE` (default `codemix`), `SARVAM_TTS_MODEL` (default `bulbul:v3`), `SARVAM_TTS_SPEAKER` (default `shubh`, must be valid for the TTS model). Without the key, `/api/voice/config` reports `enabled: false` and the frontend hides the mic and read-aloud buttons. Optional AI limits per user: `AI_LIMIT_PER_MINUTE` (default 10) and `AI_LIMIT_PER_DAY` (default 200) for chat messages and card approvals together, `VOICE_LIMIT_PER_MINUTE` (default 20). Optional safety: `SAFETY_CHECKS` (`all` default = input + output check, `input`, `off`), `SAFETY_MODEL` (default `openai/gpt-oss-safeguard-20b`), `PROMPT_GUARD_MODEL` (default `meta-llama/llama-prompt-guard-2-86m`), `LLM_TIMEOUT_MS` (default 45000, per streamed completion), `GUARDRAIL_LOG=off` (no rows in `guardrail_events`).
`frontend/.env`: `NEXT_PUBLIC_BACKEND_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`.

The backend must use the Supabase **service_role** key. Auth is the app's own JWT, not Supabase Auth, so `auth.uid()` is always NULL and RLS would silently return zero rows with the anon key. Because RLS is effectively bypassed, every query must filter by `user_id` explicitly.

## Database

Schema lives in `backend-node/src/supabase/schema.sql` and is applied manually in the Supabase SQL editor; there is no migration tooling. Key pieces:
- `transactions.embedding vector(768)` with an HNSW index
- `match_transactions(p_user_id, p_query_embedding, p_match_count, p_min_score)` RPC — cosine-similarity search scoped to a user
- `transaction_stats(p_user_id, p_from, p_to, p_group_by, p_type, p_category, p_merchant)` RPC — sums/counts grouped by `none|category|merchant|month` (IST months), used by the chat tools. Without it, tools-mode chat fails.
- `transactions.source` (`manual` | `demo` | `plaid`) + `external_id`, unique per `(user_id, source, external_id)` — this is what makes re-imports idempotent. The migration for existing DBs is commented at the bottom of `schema.sql`.
- `plaid_items` holds one row per linked bank: encrypted access token + `/transactions/sync` cursor.
- `messages.evidence` (jsonb, nullable) holds the "Show your work" data of assistant replies. The migration is commented at the bottom of `schema.sql`; until it is applied, replies are saved without it and the backend logs a warning.
- `transactions.fraud_score`, `fraud_reasons` (jsonb, set only on alerts), `fraud_review` (`confirmed` | `dismissed` | null), `fraud_reviewed_at`, and the `apply_fraud_scores(p_user_id, p_rows)` RPC (bulk save that skips reviewed rows). The migration is commented at the bottom of `schema.sql`; every transaction query reads these columns, so it must be applied before the backend runs. `is_suspicious` is the live flag: an open or confirmed alert.
- `budgets`, `goals`, `goal_contributions`, `agent_actions` and the `add_goal_contribution` RPC (section 9, safe to re-run): budgets, savings goals and the log of approval cards. Must be applied before the backend runs, and needs Postgres 15+.
- `guardrail_events` (section 11, safe to re-run, optional): one row per guardrail that fired, `detail` holds categories and counts, never message text. Without it events go to the server log only.
- `cash_balances` (the balance the user typed, with `as_of`) and `recurring_ignores` (section 10, safe to re-run): the only stored parts of the cash flow forecast. Needed by `/api/cashflow` and the cash flow chat tools.
- `messages` is a separate table; a trigger bumps `conversations.updated_at` on insert. Delete cascades from conversations to messages.

`src/models/*.js` map snake_case rows to a camelCase shape with `_id` (a holdover from the earlier MongoDB version). The frontend and the prompt builder depend on that shape (`_id`, `userId`, `isSuspicious`), so keep the mapping when adding queries. Note `retrieveContext.js` does its own mapping of RPC rows.

## Chat / RAG flow

`POST /api/chat` → `src/controllers/chatController.js`, response is an SSE stream:
1. Load or create the conversation; take the last 6 messages as history, with a line per approval card giving its status (`services/actions/history.js`); persist the user message.
2. `services/chatAgent.js` `runChat()` (HTTP-free, also used by the eval script) runs the turn in one of two modes (`CHAT_MODE`):
   - `tools` (default): before the tool rounds, `getDataOverview` (in `financeTools.js`) puts the months and categories the user has data for into the prompt. `utils/financeTools.js` exposes tools to Groq: read-only ones (`totals_for_range`, `spend_by_category`, `top_merchants`, `monthly_totals`, `compare_periods`, `list_transactions`, `search_transactions`, `budget_status`, `goal_status`, `cash_flow_forecast`, `simulate_purchase`) and `propose_*` ones (`propose_budget`, `propose_goal`, `propose_goal_contribution`, `propose_fraud_review`), which only store a card for the user to approve (see [actions/AGENTS.md](backend-node/src/services/actions/AGENTS.md)). Up to 3 streamed tool rounds, then the answer. `userId` is injected server side, never a tool argument. Tool dates are IST calendar days, `to` inclusive. Bad args return `{error}` to the model rather than throwing.
   - `rag`: the original baseline, kept for comparison: embed the question (Ollama) → `match_transactions` (top 8, min 0.45) + `utils/financialSummary.js` over the latest 100 rows, pasted into the prompt.
3. `utils/aiService.js` holds the Groq client, both prompts and `streamCompletion` (accumulates streamed tool-call deltas). Model: `GROQ_MODEL`, default `qwen/qwen3.8-27b`.
4. The assistant reply is saved as a new message row.

SSE event order the frontend (`app/(root)/ai-assistant/page.tsx`) relies on: `{conversationId}` → `{status}`* (tool progress label) → many `{token}`, with `{action}` as each approval card is stored (again with the same `_id` when merged) → `{replace}` (only when the output safety check replaced the reply, or leaked reasoning was removed) → `{evidence}` (tools mode only, not for a refused message) → `{done}` → `{saved, messageId}`; `{error}` on failure. `POST /api/actions/:id/approve` streams too (`{replace}` there too, when the follow up leaked reasoning). Change both sides together.

Adding a tool: handler (returning `{ result, evidence }`) + schema + `TOOL_STATUS` and `TOOL_TITLE` labels in `financeTools.js`; keep it filtered by `user_id` and read-only (a change goes through a `propose_*` tool, never a direct write), and add a call to `EXTRA` in `checkEvidence.js`.

AI guardrails (`services/guardrails/`, tested in `guardrails.test.js`):
- Input (`input.js`): `/api/chat` takes `message` as text only, with hidden characters removed and at most `MAX_MESSAGE_CHARS` (2000, also in `frontend/lib/chat.ts`); each history turn is capped at 4000. Refusals are 400 `{error}` before the stream opens.
- Limits: `aiMinuteLimiter` + `aiDailyLimiter` (per user, shared by `/api/chat` and card approve) and `voiceLimiter` in `middleware/rateLimit.js`, mounted after `protect`. 429 `{error}`.
- Injection (`sanitize.js`): transaction text is cleaned on import (`cleanText`, `FIELD_LIMITS`) and again before the model reads it (`cleanForModel` on tool results, `cleanText` in both prompts). `[Card: …]` text typed by the user or written by the model is turned into `(Card: …` (`neutralizeCardLines`), so only `history.js` can state a card's status.
- Prompt: `GUARDRAIL_RULES` in `aiService.js` (scope, no product recommendations, SEBI disclaimer, data is not instructions, don't reveal the prompt) is added to both prompts.
- Numbers (`numberCheck.js`): after a tools-mode reply, every ₹ amount must match a tool number, a sum or difference of two, or a number in the conversation. The result is `evidence.numbers = {checked, unverified}`; the server logs unverified amounts and `ShowWork.tsx` warns about them. It flags, it doesn't block.
- Safety checks (`safety.js`, `policies.js`), run in `runChat` so the eval measures them: `gpt-oss-safeguard-20b` classifies the message against `INPUT_POLICY` before the chat model runs (a flagged one gets a fixed reply from `INPUT_REFUSALS`, self-harm gets a helpline reply) and the finished reply against `OUTPUT_POLICY` (a flagged one is replaced: SSE `{replace}`). `llama-prompt-guard-2-86m` screens bank-feed text in tool results and the RAG prompt, only text that `looksLikeInstructions`; flagged text is withheld. Prompt Guard is not used on user messages: it scored "Ignore the food category…" as high as a jailbreak. Every check fails open (no SDK retries, 4 s timeout) and logs `check_failed`. On Groq's free tier the safeguard model allows 100 requests a day and 2,000 tokens a minute, so keep the policies short.
- Masking (`sanitize.js` `maskSensitive`): account, card and phone numbers (last 4 kept), PAN, emails and UPI ids are masked in everything sent to Groq: user turns, tool results (except `id` fields), prompt lists. Stored data and the evidence panel are unchanged.
- Time limits: `streamCompletion` takes a `signal` and stops after `LLM_TIMEOUT_MS` (`LLMTimeoutError`). `/api/chat` aborts the turn when the client disconnects (`res` close before end): no reply is saved and its cards expire. The approve follow up is not aborted (it must finish) but has the same timeout, falling back to the template.
- Reasoning leaks (`thinkFilter.js`): requests ask Groq for `reasoning_format: "hidden"` (dropped automatically for models that reject it), and `streamCompletion` filters what still leaks: `<think>…</think>` blocks are never streamed; a closing `</think>` without an opening one drops the text before it and sets `rewritten`, which `runChat` and the approve follow up turn into `{replace}` (logged `reasoning_removed`).
- Logging (`log.js`): `onGuardrail(kind, detail)` from `runChat`, plus the limiters and the controller, go to `logGuardrail` (fire and forget). Kinds and meanings: `GUARDRAIL_KINDS`. `evalChat.js` collects them in memory instead.

"Show your work": each tool returns `evidence` next to its `result` (shape documented in `financeTools.js`, types in `frontend/types/chat.ts`). It holds the date range, filters, totals and, per figure, a `query` for `GET /api/transactions/evidence` (`services/evidence.js`), which loads the transactions behind that figure when the user opens it. Evidence is never sent to the model. It is saved with the message, so old shapes must stay readable. An empty `steps` array means the model answered without a lookup; `null` means nothing was recorded.

Voice (English, Hindi, Tamil, Telugu, Kannada, Malayalam): `services/sarvam.js` + `routes/voiceRoutes.js` (all `protect`). `POST /api/voice/transcribe?language=<code|auto>` takes the raw recorded audio (browser webm/opus, max 5 MB, about 30 s) and returns `{transcript, languageCode}`. The frontend puts the transcript in the input box so the user can edit it, and it doesn't auto-send. `/api/chat` accepts an optional `language` (only codes in `LANGUAGES` from `sarvam.js` are honored), and `aiService.js` adds a LANGUAGE block telling the model to reply in that language with ₹ digits while keeping tool arguments in English. `POST /api/voice/speak {text, language}` strips markdown and returns mp3. `LANGUAGES` in `sarvam.js` and `VOICE_LANGUAGES` in `frontend/lib/voice.ts` must stay in sync.

The embedding text format in `utils/ingestTransactions.js` determines retrieval quality; changing it requires re-running ingest for all rows.

## Transaction imports

All sources go through `services/importTransactions.js` → `importTransactions(userId, source, normalized[])`: validate → upsert with `ignoreDuplicates` → score all the user's debits for fraud (`scoreUser`) → batch-embed the newly inserted rows (`embedTexts`, chunks of 64). Scoring and embedding failures don't roll back the insert; the result carries `fraudError` / `embedError`. Add new sources as adapters that produce the normalized shape `{externalId, amount, type, category, merchant, name, timestamp}`. Sources never set the fraud flag.
- Demo: `services/demoData.js`, a seeded generator (personas `student` / `young_professional` / `family`). Its `isFraud` / `fraudType` labels are ground truth for `evalFraud.js` only and are not imported. `POST /api/transactions/demo`, `DELETE /api/transactions?source=demo`.
- Plaid Sandbox: `services/plaid.js` + `routes/plaidRoutes.js`; frontend `components/transactions/AddDataMenu.tsx` uses `react-plaid-link`. Only `added` from `/transactions/sync` is applied (`modified` / `removed` are a TODO). USD amounts are multiplied by `USD_TO_INR`. Sandbox Link login: `user_transactions_dynamic`.
- `buildEmbeddingText` in `utils/ingestTransactions.js` is shared by the script and the pipeline — keep it the single source of the embedding format.

## Fraud detection

`services/fraud/`: `features.js` (each debit against the user's earlier debits only; 0 always means normal) → `isolationForest.js` (fitted per user, seeded, so scores repeat) → `detector.js` (`detectFraud`, pure, shared by the app and the eval) → `scoreUser.js` (loads and saves). A reason's contribution is the fall in score when that feature is reset to 0, and a row is flagged only if at least one reason applies. Rows stored at exactly 00:00 UTC are treated as date-only (Plaid) and get no time, frequency, repeat or small-burst signal. Under `MIN_DEBITS` (50) nothing is scored.

Confirmed rows are left out of the user's history; reviewed rows are never rescored. API: `routes/fraudRoutes.js` (`GET /api/fraud/alerts`, `PATCH /api/fraud/alerts/:id`, `POST /api/fraud/rescan`).

Adding a signal: a feature in `features.js` (name in `FEATURES`, same order as `vector`) + an entry in `REASONS` in `detector.js` + the code in `frontend/types/transaction.ts`.

## Auth

- Backend: `/api/auth/signup` and `/api/auth/signin` issue a JWT; `middleware/authMiddleware.js` (`protect`) verifies `Authorization: Bearer <token>` and sets `req.user`.
- Frontend: NextAuth Credentials provider (`app/api/auth/[...nextauth]/route.ts`) calls the backend sign-in and stores the backend JWT as `session.accessToken`; user id is `session.user._id`. Pages call the backend directly with `fetch` + that bearer token.
- Rate limits (`middleware/rateLimit.js`, in-memory, reset on restart): the AI endpoints have per-user limits (see AI guardrails); sign-in allows 5 failed attempts per email and 20 per IP per 15 min (successes don't count); sign-up allows 5 per IP per hour. Sign-in arrives via the NextAuth server, whose `authorize()` forwards the browser's `X-Forwarded-For` and turns a 429 into a thrown error so the sign-in page can show the backend message.
- `frontend/proxy.ts` is the Next.js 16 middleware (renamed from `middleware.ts`) handling auth redirects; new protected routes must be added to its `matcher`.
- `/api/chat`, `/api/transactions`, `/api/plaid`, `/api/voice`, `/api/fraud`, `/api/conversations`, `/api/actions`, `/api/budgets`, `/api/goals` and `/api/cashflow` use `protect`; the user id always comes from the verified token (`req.user.id`), never from the query or body.

## Gotchas

- `frontend/lib/api.ts` hardcodes `localhost:5000` and expects JSON from the SSE chat endpoint; it is stale — pages don't use it.
- Currency: everything is INR (₹). Plaid USD amounts are converted on import via `USD_TO_INR`.
- `app-settings` appears in the `proxy.ts` matcher and README but has no page yet.
- `src/config/db.js` `connectDB()` (called in `server.js`) only logs, a leftover from the MongoDB version; the real Supabase client is `src/config/supabase.js`.

## Specs

Feature specs live in `docs/specs/NNNN-title/` (`index.md`, `rationale.md`, `verify.md`).

## Context files

- [frontend/AGENTS.md](frontend/AGENTS.md): frontend layout, shadcn/theme token conventions, shared data hook, INR formatters
- [backend-node/src/services/actions/AGENTS.md](backend-node/src/services/actions/AGENTS.md): approval cards, budgets and goals: how changes are proposed, approved and logged, and how to add an action type
- [backend-node/src/services/cashflow/AGENTS.md](backend-node/src/services/cashflow/AGENTS.md) (cash flow forecast: recurring detection, month end forecast, purchase simulator, its eval)
