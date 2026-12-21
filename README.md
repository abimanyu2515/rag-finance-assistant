# 💰 RAG Finance Assistant

A full-stack personal finance web app with an AI assistant that answers questions about **your own transactions**. You can type or speak in English, Hindi, Tamil, Telugu, Kannada or Malayalam.

- **Accounts and data:** users sign up and sign in with the app's own **JWT auth**. Users, transactions, conversations, messages and vector embeddings all live in one **Supabase (Postgres + pgvector)** database.
- **Getting transactions in:** load a seeded **demo dataset** (student, young professional or family persona) or connect a bank through **Plaid Sandbox**. Every import goes through one pipeline that validates rows, removes duplicates, scores payments for fraud and embeds each row.
- **Embeddings:** every transaction is embedded into a **768-dimensional vector** with **nomic-embed-text** running locally on **Ollama**. The vector is stored on the transaction row itself (pgvector, HNSW index), so there is no separate vector database.
- **The assistant (tools mode, default):** the LLM on **Groq** (default `qwen/qwen3.8-27b`) calls **read-only tools**: totals, spend by category, top merchants, monthly totals, period comparisons, transaction lists, semantic search, and budget and goal status. The tools run real SQL over your data, so amounts and date ranges come from Postgres instead of being guessed by the model. The answer streams token by token over **Server-Sent Events (SSE)**.
- **Budgets, goals and approval cards:** set monthly budgets and savings goals on their own page, or just ask: "Set a ₹5,000 food budget". The assistant can only **propose** a change. It appears as a card in the chat, and nothing happens until you press **Approve**.
- **RAG mode (baseline):** the original pipeline is still available with `CHAT_MODE=rag`, for comparison. It pastes a financial summary plus the top 8 semantic matches into the prompt.
- **Voice (optional):** **Sarvam AI** transcribes speech, including Tamil + English mixed speech. The reply comes back in the language you spoke, with ₹ digits, and can be read aloud.
- **Fraud detection:** an **Isolation Forest** finds payments that don't fit the user's own habits, explains each alert in plain words, and lets the user confirm or dismiss it.
- **Frontend:** **Next.js 16**, **React 19**, **TypeScript**, **Tailwind CSS v4** and **shadcn/ui**. It has a live dashboard, a transactions page and the chat with conversation history. Light and dark themes are included.

---

## 🏗️ Architecture

```mermaid
graph TB
    Browser["Web Browser"]

    subgraph Frontend["FRONTEND · Next.js 16"]
        AuthUI["Sign in / Sign up<br/>(NextAuth Credentials)"]
        Dashboard["Dashboard"]
        TxnPage["Transactions<br/>+ Add data menu"]
        Assistant["AI Assistant<br/>(SSE chat, approval cards, mic)"]
        BudgetPage["Budgets & Goals"]
        FraudPage["Fraud Detection"]
    end

    subgraph Backend["BACKEND · Express 5"]
        JWT["JWT middleware (protect)"]

        subgraph Routes["Routes"]
            AuthR["/api/auth"]
            ChatR["/api/chat"]
            ConvR["/api/conversations"]
            TxnR["/api/transactions"]
            PlaidR["/api/plaid"]
            VoiceR["/api/voice"]
            FraudR["/api/fraud"]
            ActionR["/api/actions<br/>/api/budgets · /api/goals"]
        end

        subgraph Chat["Chat agent (services/chatAgent.js)"]
            Agent["runChat()<br/>tools mode / rag mode"]
            Tools["Finance tools<br/>(read data or propose a card, scoped to user_id)"]
            RagCtx["RAG baseline<br/>summary + top-8 matches"]
        end

        Actions["Agent actions (services/actions)<br/>validate → approve → execute → log"]
        Import["Import pipeline<br/>validate → flag → upsert → embed"]
        Demo["Demo data generator"]
        PlaidSvc["Plaid service"]
        Sarvam["Sarvam service<br/>speech to text / text to speech"]
    end

    subgraph External["EXTERNAL SERVICES"]
        Supabase[("Supabase Postgres + pgvector<br/>users · transactions · conversations<br/>messages · plaid_items<br/>budgets · goals · agent_actions")]
        Ollama[("Ollama (local)<br/>nomic-embed-text")]
        Groq[("Groq API<br/>chat LLM with tool calling")]
        PlaidAPI[("Plaid Sandbox")]
        SarvamAPI[("Sarvam AI<br/>saaras / bulbul")]
    end

    Browser --> Frontend
    AuthUI --> AuthR
    Dashboard --> TxnR
    TxnPage --> TxnR
    TxnPage --> PlaidR
    Assistant --> ChatR
    Assistant --> ConvR
    Assistant --> VoiceR
    Assistant -->|approve / reject| ActionR
    BudgetPage --> ActionR
    Dashboard --> ActionR
    FraudPage --> FraudR

    ChatR --> JWT
    TxnR --> JWT
    PlaidR --> JWT
    VoiceR --> JWT
    FraudR --> JWT
    ActionR --> JWT

    ChatR --> Agent
    Agent --> Tools
    Agent --> RagCtx
    Agent --> Groq
    Tools --> Supabase
    Tools -->|propose_*| Actions
    ActionR --> Actions --> Supabase
    Actions -->|follow up| Groq
    FraudR --> Supabase
    Tools -->|search_transactions| Ollama
    RagCtx --> Ollama
    RagCtx --> Supabase

    TxnR --> Demo --> Import
    PlaidR --> PlaidSvc --> Import
    PlaidSvc --> PlaidAPI
    Import --> Supabase
    Import --> Ollama

    VoiceR --> Sarvam --> SarvamAPI
    AuthR --> Supabase
    ConvR --> Supabase
    ChatR --> Supabase

    classDef fe fill:#e74c3c,stroke:#c0392b,color:#fff
    classDef be fill:#27ae60,stroke:#229954,color:#fff
    classDef ext fill:#2c3e50,stroke:#1a252f,color:#fff
    class AuthUI,Dashboard,TxnPage,Assistant,BudgetPage,FraudPage fe
    class JWT,AuthR,ChatR,ConvR,TxnR,PlaidR,VoiceR,FraudR,ActionR,Agent,Tools,RagCtx,Actions,Import,Demo,PlaidSvc,Sarvam be
    class Supabase,Ollama,Groq,PlaidAPI,SarvamAPI ext
```

---

## 🧠 How the assistant answers

### Tools mode (default)

The model never sees your raw table. It decides which tool to call and with what date range. The server runs the tool against Postgres, always filtered by the signed-in user's id, and the model answers from the result.

```mermaid
sequenceDiagram
    autonumber
    participant UI as AI Assistant page
    participant API as POST /api/chat
    participant Agent as chatAgent.runChat()
    participant LLM as Groq LLM
    participant Tools as financeTools.js
    participant DB as Supabase

    UI->>API: { message, conversationId?, language? } + Bearer JWT
    API->>DB: load / create conversation, save user message
    API-->>UI: SSE { conversationId }
    API->>Agent: message + last 6 messages + userId (from JWT)
    Agent->>DB: data overview (months, categories)
    loop up to 3 tool rounds
        Agent->>LLM: system prompt + history + tool schemas
        LLM-->>Agent: tool calls, e.g. spend_by_category(from, to)
        Agent-->>UI: SSE { status: "Checking spending by category…" }
        Agent->>Tools: executeTool(name, args, userId)
        Tools->>DB: transaction_stats / transactions query (user_id scoped)
        Tools-->>Agent: JSON result (or { error } to retry)
    end
    LLM-->>Agent: answer tokens (streamed)
    Agent-->>UI: SSE { token } … { token }
    API-->>UI: SSE { done }
    API->>DB: save assistant message
    API-->>UI: SSE { saved }
```

| Tool | What it answers |
|---|---|
| `totals_for_range` | Total spent, received and net for a date range |
| `spend_by_category` | Spending per category, largest first |
| `top_merchants` | Merchants ranked by spend (optionally within a category) |
| `monthly_totals` | Month-by-month totals (IST calendar months) |
| `compare_periods` | Two periods side by side, overall or per category |
| `list_transactions` | Filtered, sorted transactions (newest, oldest, largest, suspicious only, …) |
| `search_transactions` | Semantic search over embeddings (e.g. "streaming services") |
| `budget_status` | Spent and left for each budget in a month |
| `goal_status` | Saved, target, deadline and the amount needed per month for each goal |
| `propose_budget`, `propose_goal`, `propose_goal_contribution`, `propose_fraud_review` | Nothing is looked up or changed: each stores a card for the user to approve |

Dates are IST calendar days, and `to` is inclusive. The prompt carries today's date, so "last month" and "this year" resolve to exact ranges.

### Approval cards (human in the loop)

1. You ask for a change, for example "Help me save ₹50,000 by June".
2. The model calls a `propose_*` tool. The server validates it and stores a **pending card** in `agent_actions`.
3. The card in the chat shows exactly what will change. You **approve** or **reject** it. It expires after 24 hours.
4. On approval the server checks everything again, makes the change once, and the assistant confirms it with fresh figures.

The model has no tool that changes data. The Budgets & Goals page uses the same checks, and its changes are logged in the same table. Full design: [spec 0001](docs/specs/0001-agent-actions-budgets-goals/index.md).

### RAG mode (`CHAT_MODE=rag`, baseline)

```
User question
  ├── embedText(question) via Ollama → 768-dim vector
  ├── Supabase RPC match_transactions(): cosine similarity, scoped to user_id,
  │     min score 0.45 → top 8 transactions
  ├── buildFinancialSummary() over the latest 100 transactions
  │     → totals, category breakdown, merchants
  ├── Prompt = system rules + summary + matches + last 6 messages + question
  └── Groq streams the answer → SSE → frontend
```

It's kept so the two approaches can be compared with the eval script (see [Evaluating the chat](#-evaluating-the-chat)).

### Voice chat (optional, Sarvam AI)

```mermaid
sequenceDiagram
    participant User
    participant UI as Chat input
    participant API as Backend /api/voice
    participant S as Sarvam AI
    participant Chat as /api/chat

    User->>UI: tap mic, speak (max 30 s), pick language or Auto
    UI->>API: POST /transcribe?language=ta-IN|auto (webm audio)
    API->>S: speech-to-text (saaras, codemix mode)
    S-->>API: transcript + detected language
    API-->>UI: { transcript, languageCode }
    UI->>UI: transcript fills the input box (user can edit)
    User->>UI: send
    UI->>Chat: { message, language }
    Chat-->>UI: reply streamed in that language, amounts as ₹ digits
    User->>UI: tap speaker on the reply
    UI->>API: POST /speak { text, language }
    API->>S: text-to-speech (bulbul), markdown stripped
    S-->>API: audio
    API-->>UI: mp3 → plays in the browser
```

- **Languages:** English, Hindi, Tamil, Telugu, Kannada and Malayalam.
- **Mixed speech:** `codemix` mode keeps English words like "food" or "Swiggy" in English letters inside Tamil or Hindi text, so the model can still match them to categories and merchants. For example: "last month food-ku evlo spend pannen?"
- **Disabled without a key:** without `SARVAM_API_KEY`, the mic and speaker buttons are hidden and everything else works as usual.

---

## 📥 Transaction imports

```mermaid
flowchart LR
    Demo["Demo generator<br/>student / young_professional / family"] --> N
    Plaid["Plaid Sandbox<br/>/transactions/sync (USD → INR)"] --> N
    N["Normalized rows<br/>externalId, amount, type,<br/>category, merchant, timestamp"] --> V[Validate]
    V --> U["Upsert, ignore duplicates<br/>unique (user_id, source, external_id)"]
    U --> F["Score all debits for fraud<br/>Isolation Forest + reasons"]
    F --> E["Embed new rows<br/>Ollama, batches of 64"]
    E --> DB[("transactions.embedding")]
```

- **Re-imports are safe:** a row that already exists is skipped.
- **Scoring failures:** the inserted rows are kept, and the result reports `fraudError`. "Scan again" on the Fraud Detection page retries.
- **Embedding failures:** the inserted rows are kept, and the result reports `embedError`.
- **Backfill:** rows inserted by hand, or imported while Ollama was down, can be embedded later with `node src/scripts/ingest.js`. Rows without an embedding don't show up in semantic search.

---

## 🛡️ Explainable fraud detection

Each debit is compared with the user's **own earlier spending**, scored by an **Isolation Forest** written from scratch in `backend-node/src/services/fraud/`, and explained in plain words:

> 28× your usual Shopping spend · at 3 AM, when you rarely spend · new merchant

| Signal | What it measures |
|---|---|
| Amount | How far above the category's usual amount, unless this merchant was already paid that much (so rent is not flagged) |
| Time | How rarely the user spends at this hour (India time) |
| New merchant | First paid less than a day ago |
| Frequency | Payments within the last hour |
| Repeat charge | Same merchant and amount within 10 minutes |
| Small burst | Several small charges (among the user's smallest 20%) at one merchant within 30 minutes, the pattern of a stolen card being tested |

- **The reasons come from the model:** each signal is set back to normal in turn, and the fall in the score is that signal's contribution. An alert always has at least one reason.
- **Review:** on `/fraud-detection` the user reports an alert as fraud or marks it "This was me". Confirmed fraud no longer counts as normal behaviour in later scans.
- **Learning period:** the first 20 debits are never flagged, and scoring starts at 50 debits.

### Results

On 150 generated accounts not used for tuning (2.6% of debits are fraud):

| Detector | Precision | Recall | F1 |
|---|---|---|---|
| Old rule (over 4× the category median) | 37.6% | 36.4% | 0.370 |
| Isolation Forest | 70.5% | 75.6% | 0.729 |

Full tables, including each signal removed in turn: [`eval/fraud-results.md`](backend-node/eval/fraud-results.md). The forest ranks transactions almost exactly like scikit-learn's (Spearman 0.999).

```bash
cd backend-node
npm test                                                         # unit tests
node src/scripts/evalFraud.js                                    # demo data
node src/scripts/evalFraud.js --sparkov eval/data/fraudTrain.csv # plus the Kaggle dataset below
```

For the second dataset, download [Credit Card Transactions Fraud Detection](https://www.kaggle.com/datasets/kartik2112/fraud-detection) into `backend-node/eval/data/` (not committed).

**Limits:** the fraud in both datasets is simulated. The model finds *unusual* payments, so fraud that looks like normal spending is missed. About two thirds of tiny card-testing charges are caught; the first charge of a burst always looks harmless, because nothing before it is suspicious yet. Alerts appear after an import; payments are not blocked.

---

## 📁 Folder Structure

```
rag-finance-assistant/
├── AGENTS.md / CLAUDE.md                 # Context for AI coding agents
├── docs/specs/                           # Feature specs
│
├── backend-node/
│   ├── server.js                         # Express app, route registration
│   ├── eval/
│   │   ├── questions.json                # Chat eval set (incl. Hindi/Tamil/Malayalam questions)
│   │   ├── fraud-results.md              # Fraud detector precision / recall (from evalFraud.js)
│   │   └── compare_sklearn.py            # Checks our Isolation Forest against scikit-learn
│   └── src/
│       ├── config/
│       │   ├── supabase.js               # Supabase client (service_role key)
│       │   └── db.js                     # Legacy connectDB(), only logs
│       ├── controllers/
│       │   ├── authController.js         # Sign up / sign in, issues JWT
│       │   ├── chatController.js         # POST /api/chat, SSE stream
│       │   ├── actionController.js       # Approve / reject an approval card
│       │   └── conversationController.js # Conversation CRUD
│       ├── middleware/authMiddleware.js  # protect: verifies Bearer JWT
│       ├── models/                       # Supabase data access (snake_case → camelCase + _id)
│       │   ├── User.js · Transactions.js · Conversations.js · PlaidItems.js
│       │   └── AgentActions.js · Budgets.js · Goals.js
│       ├── routes/
│       │   ├── authRoutes.js · chatRoutes.js · conversationRoutes.js
│       │   ├── transactionRoutes.js      # list, demo import, delete by source
│       │   ├── plaidRoutes.js            # link token, exchange, sync, items
│       │   ├── fraudRoutes.js            # alerts, review, rescan
│       │   ├── actionRoutes.js           # approve / reject cards
│       │   ├── budgetRoutes.js           # budgets and goals
│       │   └── voiceRoutes.js            # config, transcribe, speak
│       ├── services/
│       │   ├── chatAgent.js              # runChat(): tools loop / rag baseline
│       │   ├── actions/                  # Approval cards, budgets, goals: validate, execute, log
│       │   ├── importTransactions.js     # Shared import pipeline
│       │   ├── demoData.js               # Seeded demo personas
│       │   ├── fraud/                    # features, isolationForest, detector, scoreUser + unit tests
│       │   ├── plaid.js                  # Plaid client, encrypted tokens, sync
│       │   └── sarvam.js                 # Sarvam speech to text / text to speech
│       ├── scripts/
│       │   ├── ingest.js                 # Embedding backfill
│       │   ├── evalChat.js               # Runs eval/questions.json → eval/results.md
│       │   ├── checkEvidence.js          # Checks "Show your work" figures against their transactions
│       │   └── evalFraud.js              # Fraud detector evaluation → eval/fraud-results.md
│       ├── supabase/schema.sql           # Tables, pgvector, RPCs, RLS (run in SQL editor)
│       └── utils/
│           ├── aiService.js              # Groq client, prompts, streamCompletion
│           ├── financeTools.js           # Tool schemas + handlers
│           ├── transactionStats.js       # transaction_stats RPC wrapper
│           ├── embedService.js           # Text → 768-dim vector (Ollama)
│           ├── ingestTransactions.js     # buildEmbeddingText (single embedding format)
│           ├── retrieveContext.js        # match_transactions RPC
│           └── financialSummary.js       # Summary for rag mode
│
└── frontend/
    ├── proxy.ts                          # Next.js 16 middleware: auth redirects + matcher
    ├── app/
    │   ├── (auth)/sign-in · sign-up      # Public pages
    │   ├── (root)/
    │   │   ├── layout.tsx                # Sidebar shell
    │   │   ├── dashboard/                # Balance, spending, budget, goals, fraud alerts (live)
    │   │   ├── transactions/             # Transaction table + Add data menu (live)
    │   │   ├── fraud-detection/          # Review fraud alerts with their reasons
    │   │   ├── budgets/                  # Budgets & Goals page
    │   │   └── ai-assistant/             # SSE chat, approval cards, voice, read aloud
    │   └── api/auth/[...nextauth]/       # NextAuth Credentials → backend sign-in
    ├── components/
    │   ├── assistant/                    # ChatInput, MessageList, MessageBubble, ActionCard, ShowWork, …
    │   ├── budgets/                      # Budget and goal cards and forms
    │   ├── dashboard/                    # Dashboard cards + RangeSelect
    │   ├── fraud/AlertCard.tsx           # One alert: reasons, confirm / dismiss
    │   ├── transactions/AddDataMenu.tsx  # Demo data + Plaid Link
    │   ├── Sidebar.tsx · ChatHistory.tsx · PageShell.tsx · ThemeToggle.tsx
    │   └── ui/                           # shadcn/ui primitives
    ├── lib/
    │   ├── useTransactions.ts            # Shared transactions hook
    │   ├── useFraudAlerts.ts             # Fraud alerts and the actions on them
    │   ├── useBudgets.ts                 # Budgets and goals, and the actions on them
    │   ├── sse.ts                        # Reads the chat and approve streams
    │   ├── dashboard.ts                  # INR formatters, range filters
    │   ├── voice.ts · useRecorder.ts     # Voice language picker, /api/voice calls, mic recorder
    │   └── api.ts                        # Stale, unused
    └── types/                            # chat.ts, transaction.ts, fraud.ts, budget.ts, global.d.ts
```

---

## 🧰 Tech Stack

### Backend

| Technology | Purpose |
|---|---|
| **Node.js** (v22+) + **Express 5** | API server (plain JS, ES modules) |
| **@supabase/supabase-js** | Postgres + pgvector access |
| **groq-sdk** | Chat LLM with streaming tool calls |
| **axios** | Ollama embeddings API |
| **plaid** | Plaid Sandbox bank connection |
| **jsonwebtoken** + **bcryptjs** | JWT auth, password hashing |
| Native `fetch` / `FormData` | Sarvam AI speech APIs |

### Frontend

| Technology | Purpose |
|---|---|
| **Next.js 16** (App Router) + **React 19** + **TypeScript** | App framework |
| **Tailwind CSS v4** + **shadcn/ui** (Radix) | Styling and components, light/dark theme |
| **NextAuth v4** | Credentials sign-in holding the backend JWT |
| **Recharts** | Dashboard charts |
| **react-markdown** + **remark-gfm** | Rendering assistant replies |
| **react-plaid-link** | Plaid Link widget |
| **sonner** · **lucide-react** | Toasts, icons |

### External services

| Service | Used for | Required? |
|---|---|---|
| **Supabase** | Postgres + pgvector, all app data | Yes |
| **Groq** | Chat LLM (`GROQ_MODEL`, must support tool calling) | Yes |
| **Ollama** (local) | `nomic-embed-text` embeddings only | Yes (for embedding and semantic search) |
| **Plaid Sandbox** | Test bank connection | Optional |
| **Sarvam AI** | Voice: speech to text and text to speech in Indian languages | Optional |

---

## 📋 Prerequisites

### 1. Node.js v22+

```bash
node --version    # v22.x or higher
```

### 2. Supabase project

1. Create a project at https://supabase.com.
2. In the **SQL Editor**, run `backend-node/src/supabase/schema.sql`. It creates:
   - the tables (`users`, `transactions`, `conversations`, `messages`, `plaid_items`, `budgets`, `goals`, `goal_contributions`, `agent_actions`)
   - the `vector` extension and the HNSW index
   - the `match_transactions`, `transaction_stats`, `apply_fraud_scores` and `add_goal_contribution` RPCs. Tools-mode chat fails without `transaction_stats`, and fraud scoring without `apply_fraud_scores`.
   - the RLS policies

   If your database is older than a feature (`source` / `external_id`, `messages.evidence`, fraud detection), run its migration, commented at the bottom of the file. For fraud detection, also run section 7c, and do both **before** starting the backend. For budgets, goals and approval cards, run section 9 (safe to re-run, needs Postgres 15+).
3. Under **Project Settings → API**, copy the Project URL into `SUPABASE_URL` and the **service_role** key into `SUPABASE_SERVICE_ROLE_KEY`.

> **Use the service_role key, not the anon key.** The app uses its own JWT, not Supabase Auth, so `auth.uid()` is always NULL. With the anon key, RLS would silently return zero rows. Because RLS is bypassed, every backend query filters by `user_id` itself.

There's no migration tooling. Schema changes are applied by hand in the SQL editor.

### 3. Ollama (embeddings only)

```bash
# https://ollama.com/download
ollama pull nomic-embed-text   # 768-dim embedding model
ollama list
```

The chat model runs on Groq, so you don't need a local LLM.

### 4. API keys

- **Groq:** https://console.groq.com/keys (required)
- **Plaid:** https://dashboard.plaid.com/developers/keys (optional, Sandbox keys)
- **Sarvam AI:** https://dashboard.sarvam.ai (optional, for voice)

---

## ⚙️ Environment Variables

### Backend: `backend-node/.env`

```env
# Server
PORT=5000

# Supabase (service_role key, see above)
SUPABASE_URL=https://<your-project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# JWT secret (long random string)
JWT_SECRET=your_jwt_secret

# Ollama (embeddings)
OLLAMA_URL=http://localhost:11434

# Groq (chat LLM)
GROQ_API_KEY=your_groq_api_key
# GROQ_MODEL=qwen/qwen3.8-27b     # optional, must support tool calling
# CHAT_MODE=tools                  # optional: tools (default) | rag (baseline)

# Plaid Sandbox (optional, enables "Connect bank")
PLAID_CLIENT_ID=your_plaid_client_id
PLAID_SECRET=your_plaid_sandbox_secret
PLAID_ENV=sandbox
# 32-byte hex key that encrypts stored Plaid access tokens (AES-256-GCM):
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
PLAID_TOKEN_KEY=64_hex_chars
USD_TO_INR=83                      # Plaid sandbox amounts are USD

# Sarvam AI voice (optional, enables the mic and read aloud)
SARVAM_API_KEY=your_sarvam_api_key
# SARVAM_STT_MODEL=saaras:v3
# SARVAM_STT_MODE=codemix          # or: transcribe
# SARVAM_TTS_MODEL=bulbul:v3
# SARVAM_TTS_SPEAKER=shubh         # must be valid for the TTS model
```

If the Plaid variables are missing, `/api/plaid/*` returns 503 and the bank actions are hidden. If `SARVAM_API_KEY` is missing, the voice buttons are hidden. Restart the backend after editing `.env`.

### Frontend: `frontend/.env`

```env
NEXT_PUBLIC_BACKEND_URL=http://localhost:5000
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=your_nextauth_secret
```

---

## 🚀 Getting Started

```bash
# Terminal 1: Ollama
ollama serve

# Terminal 2: backend
cd backend-node
npm install
npm run dev            # nodemon on PORT (5000)

# Terminal 3: frontend
cd frontend
npm install
npm run dev            # http://localhost:3000
```

Then:

1. **Sign up** at `/sign-up` and **sign in**.
2. Open **Transactions → Add data**:
   - **Load demo data:** 6 months of realistic INR transactions for a student, young professional or family persona, including a few fraudulent ones for the detector to find.
   - **Connect bank:** Plaid Link in Sandbox mode. Log in with `user_transactions_dynamic` and any password.

   Imported rows are embedded right away.
3. Check the **Dashboard**, then ask the **AI Assistant** things like "How much did I spend on food last month?" or "Compare my spending with the month before". Try "Set a ₹5,000 food budget" too, and approve the card. With Sarvam configured, tap the mic and ask in your language.

---

## 🧪 Evaluating the chat

The only unit tests cover the fraud detector (`npm test` in `backend-node`). The chat eval runs `backend-node/eval/questions.json` against a user who has **young_professional** demo data. For each question it calls the tools directly to get the ground truth, then checks that the right numbers and names appear in the answer:

```bash
cd backend-node
node src/scripts/evalChat.js --email you@example.com [--modes rag,tools] [--only 1,4,21]
# → writes eval/results.md
```

Questions with a `language` field (Hindi, Tamil, Tamil + English, Malayalam) are sent the same way voice input is.

Action questions ("Set a ₹5,000 food budget") pass when the right card is proposed with the right values. Plain questions are also checked for cards that should not be there. The eval never writes a card or changes a budget or goal.

---

## 🖥️ Commands Reference

| Action | Command | Directory |
|---|---|---|
| Start backend (dev) | `npm run dev` | `backend-node/` |
| Embedding backfill | `node src/scripts/ingest.js` | `backend-node/` |
| Chat eval | `node src/scripts/evalChat.js --email <user>` | `backend-node/` |
| Start frontend (dev) | `npm run dev` | `frontend/` |
| Build / start frontend | `npm run build` / `npm run start` | `frontend/` |
| Lint frontend | `npm run lint` | `frontend/` |
| Start Ollama | `ollama serve` | anywhere |
| Pull embedding model | `ollama pull nomic-embed-text` | anywhere |

Optional Ollama tip: set `OLLAMA_KEEP_ALIVE=-1` before `ollama serve` so the embedding model stays loaded between requests.

---

## 📡 API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/signup` | none | Register a new user |
| `POST` | `/api/auth/signin` | none | Sign in, returns a JWT |
| `POST` | `/api/chat` | JWT | Chat turn, SSE stream: `{conversationId}` → `{status}`* → `{token}`* with `{action}` per approval card → `{evidence}` → `{done}` → `{saved, messageId}` (`{error}` on failure). Body: `{ message, conversationId?, language? }` |
| `GET` | `/api/conversations` | JWT | List a user's conversations |
| `GET` | `/api/conversations/:id` | JWT | One conversation with its messages |
| `POST` | `/api/conversations` | JWT | Create a conversation |
| `POST` | `/api/conversations/:id/messages` | JWT | Append a message |
| `PATCH` | `/api/conversations/:id/title` | JWT | Rename a conversation |
| `DELETE` | `/api/conversations/:id` | JWT | Delete a conversation (messages cascade) |
| `GET` | `/api/transactions` | JWT | Latest 100 transactions, newest first |
| `POST` | `/api/transactions/demo` | JWT | Generate and import demo data `{ persona, months }` |
| `DELETE` | `/api/transactions?source=demo\|plaid` | JWT | Remove one source's data (`plaid` also unlinks banks) |
| `GET` | `/api/fraud/alerts?status=open\|confirmed\|dismissed` | JWT | Fraud alerts with reasons, counts per status, and learning state |
| `PATCH` | `/api/fraud/alerts/:id` | JWT | Review an alert `{ review: "confirmed" \| "dismissed" \| null }` |
| `POST` | `/api/fraud/rescan` | JWT | Score all debits again |
| `POST` | `/api/actions/:id/approve` | JWT | Run a pending card, SSE stream: `{action}` → `{token}`* → `{done}` → `{saved, messageId}`. 404, 409 (already decided) or 410 (expired) as JSON |
| `POST` | `/api/actions/:id/reject` | JWT | Reject a pending card |
| `GET` | `/api/budgets?month=YYYY-MM` | JWT | Budgets with spent and remaining, plus the user's categories |
| `PUT` | `/api/budgets` | JWT | Create or change one `{ category \| null, amount }` (`null` = overall) |
| `DELETE` | `/api/budgets/:id` | JWT | Delete a budget |
| `GET` · `POST` | `/api/goals` | JWT | List goals, or create one `{ name, targetAmount, deadline }` |
| `PATCH` · `DELETE` | `/api/goals/:id` | JWT | Change or delete a goal |
| `POST` | `/api/goals/:id/contributions` | JWT | Add money `{ amount, note? }` (negative withdraws) |
| `GET` | `/api/plaid/items` | JWT | Linked sandbox banks |
| `POST` | `/api/plaid/link-token` | JWT | Token for Plaid Link |
| `POST` | `/api/plaid/exchange` | JWT | Exchange the public token, store the item, import |
| `POST` | `/api/plaid/sync` | JWT | Pull new transactions for every linked bank |
| `GET` | `/api/voice/config` | JWT | `{ enabled, languages }` |
| `POST` | `/api/voice/transcribe?language=<code\|auto>` | JWT | Raw audio body (≤5 MB) → `{ transcript, languageCode }` |
| `POST` | `/api/voice/speak` | JWT | `{ text, language }` → `audio/mpeg` |

---

## 🔒 Security and Limitations

### Security
- **JWT auth:** every route except sign up and sign in requires `Authorization: Bearer <token>`. The chat tools read the user id from the verified token, never from the request body or the model.
- **Passwords** are hashed with bcrypt.
- **Rate limiting** on auth: 5 failed sign-ins per email and 20 per IP every 15 minutes, 5 sign-ups per IP per hour. Limits are kept in memory, so they reset when the server restarts and aren't shared across instances.
- **Service role key (backend only):** it bypasses RLS, so every query filters by `user_id` explicitly. Never expose this key to the frontend.
- **RLS policies** exist in the schema for a possible future move to Supabase Auth, but the service role key bypasses them today.
- **Plaid access tokens** are stored encrypted with AES-256-GCM (`PLAID_TOKEN_KEY`).
- **Secrets** live in `.env` files, which must never be committed.

### Known limitations
- **CORS is open.** `cors()` runs with defaults and accepts any origin. Restrict it before deploying.
- **Plaid sync** only applies `added` transactions. `modified` and `removed` are still a TODO.
- **The Transactions page and dashboard** load the latest 100 transactions. The assistant's tools see the full history.
- **Voice quality** depends on Sarvam. Malayalam and Kannada are the least tested, and recordings are capped at 30 seconds.
- **Missing pages:** `app-settings` is listed in the route matcher but has no page yet.
- **No role-based access** or admin panel.

---

## 🤝 Contributions

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes
4. Push and open a Pull Request

See [AGENTS.md](AGENTS.md) for architecture notes and conventions. For major changes, open an issue first.

---

## 📄 License

This project is for educational and personal use.
