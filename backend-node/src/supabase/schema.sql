-- ============================================================================
-- QueryFi — Supabase (Postgres) Schema
-- Replaces: MongoDB (users, transactions, conversations) + Qdrant (vectors)
-- ============================================================================

-- 1. Extensions ---------------------------------------------------------------
create extension if not exists "pgcrypto";   -- gen_random_uuid()
create extension if not exists "vector";     -- pgvector for embeddings


-- 2. Users ---------------------------------------------------------------------
-- NOTE: We are NOT using Supabase Auth here — keeping your existing
-- bcrypt + jsonwebtoken flow so the auth controller logic barely changes.
-- If you later want Supabase Auth, this table would instead extend
-- auth.users — that's a separate, optional migration.
create table if not exists public.users (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  email       text not null unique,
  password    text not null,              -- bcrypt hash
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_users_email on public.users (email);


-- 3. Transactions ----------------------------------------------------------------
create table if not exists public.transactions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users(id) on delete cascade,
  amount        numeric(14, 2) not null,
  category      text,
  merchant      text,
  name          text,
  type          text not null check (type in ('credit', 'debit')),
  is_suspicious boolean not null default false,  -- live flag: open or confirmed alert
  timestamp     timestamptz not null default now(),

  -- Fraud detection (services/fraud/). Reasons are set only on alerts:
  -- [{ code, text, contribution }]. The review is the user's verdict.
  fraud_score       real,
  fraud_reasons     jsonb,
  fraud_review      text check (fraud_review in ('confirmed', 'dismissed')),
  fraud_reviewed_at timestamptz,

  -- Embedding lives directly on the row — no more separate vector DB,
  -- no more mongoId <-> Qdrant point-id cross-referencing.
  embedding     vector(768),

  -- Where the row came from and its id in that source, so re-imports
  -- (demo reload, Plaid re-sync) are idempotent.
  source        text not null default 'manual' check (source in ('manual', 'demo', 'plaid')),
  external_id   text,

  created_at    timestamptz not null default now(),

  constraint uq_transactions_source_external unique (user_id, source, external_id)
);

create index if not exists idx_transactions_user_id on public.transactions (user_id);
create index if not exists idx_transactions_user_timestamp on public.transactions (user_id, "timestamp" desc);

create index if not exists idx_transactions_fraud_alerts
  on public.transactions (user_id, "timestamp" desc)
  where fraud_reasons is not null;

-- ANN index for cosine similarity search (HNSW — good recall/speed tradeoff).
-- Build this AFTER you've ingested a meaningful number of rows for best results;
-- it still works fine on an empty/small table, just less optimized.
create index if not exists idx_transactions_embedding
  on public.transactions
  using hnsw (embedding vector_cosine_ops);


-- 3b. Plaid items (one row per linked bank connection) -----------------------
-- access_token_enc is AES-256-GCM ciphertext (see services/plaid.js); the
-- plaintext Plaid access token is never stored.
create table if not exists public.plaid_items (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.users(id) on delete cascade,
  item_id           text not null unique,
  access_token_enc  text not null,
  institution_name  text,
  sync_cursor       text,
  created_at        timestamptz not null default now()
);

create index if not exists idx_plaid_items_user_id on public.plaid_items (user_id);


-- 4. Conversations -----------------------------------------------------------
create table if not exists public.conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  title       text not null default 'New Chat',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_conversations_user_updated
  on public.conversations (user_id, updated_at desc);


-- 5. Messages (split out of the old embedded array) --------------------------
create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null,
  -- "Show your work" data for assistant replies: the lookups, date ranges and
  -- totals behind the answer (shape in utils/financeTools.js). Null otherwise.
  evidence        jsonb,
  created_at      timestamptz not null default now()
);

create index if not exists idx_messages_conversation_id
  on public.messages (conversation_id, created_at asc);


-- 6. Keep conversations.updated_at fresh whenever a message is added ----------
create or replace function public.touch_conversation_updated_at()
returns trigger
language plpgsql
as $$
begin
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists trg_touch_conversation on public.messages;
create trigger trg_touch_conversation
after insert on public.messages
for each row
execute function public.touch_conversation_updated_at();


-- 7. Vector similarity search RPC ---------------------------------------------
-- Mirrors retrieveContext.js: top-K cosine-similarity search scoped to a user,
-- with a minimum-score floor (0.45, same as the Qdrant MIN_SCORE).
-- Cosine DISTANCE (<=>) ranges 0..2; we convert to a similarity score (1 - distance/2... )
-- but to stay numerically identical to Qdrant's cosine "score" (which is
-- 1 - cosine_distance, range -1..1, practically 0..1 for normalized embeddings),
-- we compute similarity = 1 - (embedding <=> query_embedding).
create or replace function public.match_transactions(
  p_user_id        uuid,
  p_query_embedding vector(768),
  p_match_count    int default 8,
  p_min_score      float default 0.45
)
returns table (
  id            uuid,
  user_id       uuid,
  amount        numeric,
  category      text,
  merchant      text,
  name          text,
  type          text,
  is_suspicious boolean,
  "timestamp"   timestamptz,
  similarity    float
)
language sql
stable
as $$
  select
    t.id,
    t.user_id,
    t.amount,
    t.category,
    t.merchant,
    t.name,
    t.type,
    t.is_suspicious,
    t."timestamp",
    1 - (t.embedding <=> p_query_embedding) as similarity
  from public.transactions t
  where t.user_id = p_user_id
    and t.embedding is not null
    and 1 - (t.embedding <=> p_query_embedding) >= p_min_score
  order by t.embedding <=> p_query_embedding
  limit p_match_count;
$$;


-- 7b. Aggregation RPC for the chat tools (utils/financeTools.js) --------------
-- Sums amounts for one user over [p_from, p_to), optionally grouped by
-- category / merchant / month. Runs in Postgres so totals cover every row,
-- not just the latest 100 the summary sees (and dodge PostgREST's row cap).
-- Null filters are ignored. Category / merchant match case-insensitively
-- (merchant is a substring match).
create or replace function public.transaction_stats(
  p_user_id  uuid,
  p_from     timestamptz default null,
  p_to       timestamptz default null,
  p_group_by text default 'none',   -- none | category | merchant | month
  p_type     text default null,     -- credit | debit | null (both)
  p_category text default null,
  p_merchant text default null
)
returns table (
  group_key text,
  type      text,
  total     numeric,
  txn_count bigint
)
language sql
stable
as $$
  select
    case p_group_by
      when 'category' then coalesce(t.category, 'Uncategorized')
      when 'merchant' then coalesce(t.merchant, 'Unknown')
      when 'month'    then to_char(t."timestamp" at time zone 'Asia/Kolkata', 'YYYY-MM')
      else 'all'
    end as group_key,
    t.type,
    sum(t.amount) as total,
    count(*)      as txn_count
  from public.transactions t
  where t.user_id = p_user_id
    and (p_from is null or t."timestamp" >= p_from)
    and (p_to   is null or t."timestamp" <  p_to)
    and (p_type is null or t.type = p_type)
    and (p_category is null or lower(t.category) = lower(p_category))
    and (p_merchant is null or t.merchant ilike '%' || p_merchant || '%')
  group by 1, 2
  order by 3 desc;
$$;


-- 7c. Save fraud scores (services/fraud/scoreUser.js) --------------------------
-- One bulk update instead of a request per row. Rows the user already reviewed
-- and rows that did not change are left alone. Backend only.
-- p_rows: [{ id, score, reasons }], reasons null = not an alert.
create or replace function public.apply_fraud_scores(p_user_id uuid, p_rows jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.transactions t
  set fraud_score   = r.score,
      fraud_reasons = r.reasons,
      is_suspicious = r.reasons is not null
  from (
    select x.id, x.score, nullif(x.reasons, 'null'::jsonb) as reasons
    from jsonb_to_recordset(p_rows) as x(id uuid, score real, reasons jsonb)
  ) r
  where t.id = r.id
    and t.user_id = p_user_id
    and t.fraud_review is null
    and (t.fraud_score, t.fraud_reasons, t.is_suspicious)
        is distinct from (r.score, r.reasons, r.reasons is not null);
$$;

revoke execute on function public.apply_fraud_scores(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_fraud_scores(uuid, jsonb) to service_role;


-- 8. Row Level Security --------------------------------------------------------
-- Since the backend uses the Supabase service-role key (server-side, trusted),
-- RLS is a defense-in-depth layer, not the primary access control — the
-- Express JWT middleware (authMiddleware.js) remains the primary gate.
-- These policies matter most if you ever call Supabase directly from the
-- frontend with a user-scoped (anon/authenticated) key.

alter table public.users enable row level security;
alter table public.transactions enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.plaid_items enable row level security;

-- Service role bypasses RLS by default in Supabase, so no explicit policy
-- is required for the backend to function. The policies below are useful
-- ONLY if you adopt Supabase Auth later and call Postgres from the client
-- with auth.uid(). They are harmless no-ops otherwise (service role ignores them).

create policy "Users can view their own transactions"
  on public.transactions for select
  using (auth.uid() = user_id);

create policy "Users can view their own conversations"
  on public.conversations for select
  using (auth.uid() = user_id);

create policy "Users can view their own messages"
  on public.messages for select
  using (
    conversation_id in (
      select id from public.conversations where user_id = auth.uid()
    )
  );


-- 9. Budgets, goals and agent actions (services/actions/) ---------------------
-- The chat model can only PROPOSE a change (an agent_actions row in 'pending');
-- it runs when the user approves the card. The Budgets & Goals page goes through
-- the same executors and logs its changes here too, with origin 'manual'.
-- Derived, never stored: goal saved total and state, budget spent.

create table if not exists public.budgets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  category    text,                        -- null = overall spending (all debits)
  amount      numeric(14, 2) not null check (amount > 0 and amount <= 10000000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint uq_budgets_user_category unique nulls not distinct (user_id, category)
);

create table if not exists public.goals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.users(id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 60),
  target_amount  numeric(14, 2) not null check (target_amount > 0 and target_amount <= 10000000),
  deadline       date not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create unique index if not exists uq_goals_user_name on public.goals (user_id, lower(name));

-- A withdrawal is a negative amount. add_goal_contribution keeps the sum >= 0.
create table if not exists public.goal_contributions (
  id          uuid primary key default gen_random_uuid(),
  goal_id     uuid not null references public.goals(id) on delete cascade,
  user_id     uuid not null references public.users(id) on delete cascade,
  amount      numeric(14, 2) not null check (amount <> 0 and abs(amount) <= 10000000),
  note        text,
  created_at  timestamptz not null default now()
);

create index if not exists idx_goal_contributions_goal on public.goal_contributions (goal_id);

create table if not exists public.agent_actions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.users(id) on delete cascade,
  origin           text not null check (origin in ('agent', 'manual')),
  conversation_id  uuid references public.conversations(id) on delete cascade,
  message_id       uuid references public.messages(id) on delete set null,
  language         text,   -- voice language of the proposing turn (agent rows only)
  type             text not null check (type in (
                     'budget_set', 'budget_delete', 'goal_create', 'goal_update',
                     'goal_delete', 'goal_contribute', 'fraud_review')),
  params           jsonb not null,   -- server validated, never raw model arguments
  preview          jsonb not null,   -- what the card shows
  status           text not null check (status in ('pending', 'executed', 'failed', 'rejected', 'expired')),
  result           jsonb,
  created_at       timestamptz not null default now(),
  expires_at       timestamptz,
  decided_at       timestamptz,      -- set by the claim step, before executing
  constraint ck_agent_actions_conversation check (origin = 'manual' or conversation_id is not null)
);

create index if not exists idx_agent_actions_conversation on public.agent_actions (conversation_id, created_at);
create index if not exists idx_agent_actions_user on public.agent_actions (user_id, created_at desc);

-- Adds (or, when negative, withdraws) goal money. The goal row lock makes the
-- "never below ₹0" check safe when two requests arrive at once.
-- Errors: 'goal_not_found', or 'below_zero' with the saved total in DETAIL.
create or replace function public.add_goal_contribution(
  p_user_id uuid,
  p_goal_id uuid,
  p_amount  numeric,
  p_note    text default null
)
returns numeric
language plpgsql
set search_path = ''
as $$
declare
  v_saved numeric;
begin
  perform 1 from public.goals where id = p_goal_id and user_id = p_user_id for update;
  if not found then
    raise exception 'goal_not_found';
  end if;

  select coalesce(sum(amount), 0) into v_saved
  from public.goal_contributions
  where goal_id = p_goal_id;

  if v_saved + p_amount < 0 then
    raise exception 'below_zero' using detail = v_saved::text;
  end if;

  insert into public.goal_contributions (goal_id, user_id, amount, note)
  values (p_goal_id, p_user_id, p_amount, p_note);

  return v_saved + p_amount;
end;
$$;

revoke execute on function public.add_goal_contribution(uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.add_goal_contribution(uuid, uuid, numeric, text) to service_role;

alter table public.budgets enable row level security;
alter table public.goals enable row level security;
alter table public.goal_contributions enable row level security;
alter table public.agent_actions enable row level security;


-- 10. Cash flow forecast (services/cashflow/) ---------------------------------
-- Only two things are stored: the balance the user typed (rolled forward by
-- the transactions after as_of) and the recurring series they chose to hide.
-- Series, forecasts and purchase scenarios are derived on every request.

create table if not exists public.cash_balances (
  user_id     uuid primary key references public.users(id) on delete cascade,
  amount      numeric(14, 2) not null check (abs(amount) <= 10000000),
  as_of       timestamptz not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.recurring_ignores (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  series_key  text not null check (series_key ~ '^(debit|credit):[a-z ]{1,80}$'),
  label       text not null check (char_length(label) <= 120),
  created_at  timestamptz not null default now(),
  constraint uq_recurring_ignores_user_key unique (user_id, series_key)
);

alter table public.cash_balances enable row level security;
alter table public.recurring_ignores enable row level security;


-- 11. Guardrail events (services/guardrails/log.js) -------------------------
-- One row each time an AI guardrail fires (rate limit, refused message,
-- replaced reply, masked identifiers, ...), for node src/scripts/guardrailReport.js.
-- detail holds categories, counts and lengths only, never message text.
-- Safe to re-run. Without it the backend logs events to the console only.

create table if not exists public.guardrail_events (
  id          bigint generated always as identity primary key,
  user_id     uuid references public.users(id) on delete cascade,
  kind        text not null check (char_length(kind) <= 40),
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists idx_guardrail_events_created
  on public.guardrail_events (created_at desc);
create index if not exists idx_guardrail_events_user
  on public.guardrail_events (user_id, created_at desc);

alter table public.guardrail_events enable row level security;


-- ============================================================================
-- Migration for databases created before transaction imports existed.
-- Paste into the Supabase SQL editor once; safe to re-run.
-- ============================================================================
-- alter table public.transactions
--   add column if not exists source text not null default 'manual'
--     check (source in ('manual', 'demo', 'plaid')),
--   add column if not exists external_id text;
--
-- alter table public.transactions
--   drop constraint if exists uq_transactions_source_external;
-- alter table public.transactions
--   add constraint uq_transactions_source_external unique (user_id, source, external_id);
--
-- (then run section 3b above to create public.plaid_items, and
--  `alter table public.plaid_items enable row level security;`)


-- ============================================================================
-- Migration for databases created before "Show your work" existed.
-- Paste into the Supabase SQL editor once; safe to re-run.
-- ============================================================================
-- alter table public.messages add column if not exists evidence jsonb;


-- ============================================================================
-- Migration for databases created before fraud detection existed.
-- Paste into the Supabase SQL editor once; safe to re-run. Run it BEFORE
-- starting the backend, whose queries read these columns.
-- ============================================================================
-- alter table public.transactions
--   add column if not exists fraud_score real,
--   add column if not exists fraud_reasons jsonb,
--   add column if not exists fraud_review text check (fraud_review in ('confirmed', 'dismissed')),
--   add column if not exists fraud_reviewed_at timestamptz;
--
-- create index if not exists idx_transactions_fraud_alerts
--   on public.transactions (user_id, "timestamp" desc)
--   where fraud_reasons is not null;
--
-- (then run section 7c above to create public.apply_fraud_scores)


-- ============================================================================
-- Migration for databases created before budgets, goals and agent actions
-- existed. Paste section 9 above into the Supabase SQL editor once; it is safe
-- to re-run. Run it before starting the backend: opening a conversation reads
-- public.agent_actions. Needs Postgres 15+ (unique nulls not distinct).
-- ============================================================================


-- ============================================================================
-- Migration for databases created before the cash flow forecast existed.
-- Paste section 10 above into the Supabase SQL editor once; it is safe to
-- re-run. Run it before using the Cash Flow page or the cash flow chat tools.
-- ============================================================================


-- ============================================================================
-- Migration for databases created before guardrail events existed.
-- Paste section 11 above into the Supabase SQL editor once; it is safe to
-- re-run. Optional: without it, guardrail events go to the server log only.
-- ============================================================================
