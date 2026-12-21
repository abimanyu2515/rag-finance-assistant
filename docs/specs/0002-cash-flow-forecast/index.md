# 0002. Cash flow forecast and "Can I afford this?" simulator

**Date**: 2026-12-21
**Status**: In Progress

## Summary

The app will find your recurring payments (salary, rent, subscriptions, EMIs) with simple rules it can explain, predict your bank balance at the end of the month with a low to high range, and let you test a purchase such as "a ₹60,000 phone on 12 month EMI" before you buy it. You type in your bank balance once, and the app keeps it current from the transactions that come in after that. Everything is worked out on request by one backend engine, shared by a new Cash Flow page, a dashboard card, two read only chat tools, and an offline eval script that measures how accurate it is. Only two small tables are new: your entered balance and the recurring items you chose to hide.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Requirements

**User stories**:
- As a user, I want to see what my balance will be at the end of the month so that I know whether I am on track before it is too late.
- As a user, I want the app to find my regular bills and income by itself so that I don't have to list them.
- As a user, I want to ask "can I afford a ₹60,000 phone on EMI?" and get a clear yes, tight or no with the numbers behind it, on the page or in chat (typed or spoken).
- As the project author, I want a measured accuracy figure so that examiners can see the forecast is more than a guess.

**Acceptance criteria** (the contract):

*Balance*
- **AC-1**: On the Cash Flow page the user can save their current bank balance in ₹ (a number with up to 2 decimals, may be negative for an overdraft, at most ₹1,00,00,000 either way). It is stored with `as_of` set to the moment it was saved; saving again replaces it. The page and every forecast show the **current balance** = saved amount + credits − debits of every transaction whose `timestamp` is after `as_of` and not after now (all rows, flagged ones included, because that money really moved; future stamped rows count once their time arrives). Date only rows (stored at exactly 00:00 UTC, as Plaid sends them) count when their India time date is after the India time date of `as_of`. Rows are read in pages of 1,000 (PostgREST's limit), so none are silently dropped.
- **AC-2**: Without a saved balance the Cash Flow page shows only a short explanation and the balance form, nothing else. The dashboard card shows "Set your balance" linking to the page.
- **AC-3**: If the user's earliest usable transaction (see AC-20) is less than 60 days before today (India time), the page shows "Need about 2 months of transactions to forecast" with a link to load demo data, and no forecast, chart or simulator.

*Recurring payments*
- **AC-4**: Recurring series are detected from the last 180 days of usable transactions. A series is transactions of the same type and the same normalized merchant (`merchant`, or `name` when `merchant` is empty; lowercase, digits and punctuation removed, spaces collapsed, cut to 80 characters; rows whose normalized name is empty are never part of a series) with at least 3 occurrences, a median gap of 6 to 8 days (weekly) or 26 to 35 days (monthly), and at least 75% of gaps inside that range. Amounts: a series is **fixed** when at least 80% of its amounts are within 15% of the series median, **variable** (e.g. electricity) when at least 80% are within 50%; anything wider is not a series. The expected amount of either kind is the median of the last 3 occurrences, so a price rise is followed. A series is **active** if its last occurrence is no older than its cadence (7 or 31 days) plus 10 days; inactive series are not shown or used, and their rows count as everyday spending. Bi weekly, quarterly and yearly bills are out of scope. For each demo persona, every item in its `recurring` list (BESCOM and Tata Power included) is detected and active once 90 days of data exist.
- **AC-5**: The page lists active series: merchant (as last seen), credit or debit, cadence, expected amount (median of the last 3 occurrences), next expected date, and a plain reason such as "6 times, about every 30 days, amount steady". Each has an Ignore action; ignored series move to a collapsed "Ignored" list (built from the stored ignore rows and their saved label, so an item stays restorable even after its series stops being detected) with a Restore action, persist across reloads, and stop counting as recurring everywhere (forecast, buffer, income ratio, chat). Their transactions count as everyday spending again. When no active series is found, the list shows "No regular bills found yet" and the forecast runs on everyday spending alone.

*Forecast*
- **AC-6**: The headline shows the projected balance on the last day of the current India time month as an expected figure plus a low to high range. Projection covers the days after today: expected = current balance + recurring credits due − recurring debits due − predicted everyday spending. Everyday spending per day is the mean of daily totals of non recurring usable debits over the last 90 complete days (days with no spending count as ₹0; if under 90 days exist, all complete days are used), separately for weekdays and weekends, each with its standard deviation. The range is an 80% band: low and high = expected ∓ 1.28 × √(sum of the daily variances of the days projected so far); recurring amounts add no variance. On the last day of the month there are no days left, so low = high = expected. Non recurring credits (refunds, cashback, one off transfers in) are never forecast. Next due dates: monthly series fall on the day of month of their latest occurrence (clamped to the month's last day), weekly series on the latest occurrence + 7 days, repeated forward.
- **AC-7**: An expected occurrence counts as **seen** when a row of that series falls within 5 days either side of its due date (a monthly series is seen at most once per due date). One due today or earlier and not yet seen is still counted, placed on tomorrow in the projection and shown as "late" when past due, until 7 days after its due date; after that it is treated as skipped for that period.
- **AC-8**: A 6 month outlook shows the projected balance at the end of each of the next 6 months, using the same rules (recurring items continue on their cadence, everyday spending continues at the current averages).
- **AC-9**: The chart has a "This month" view (daily: solid line for actual balance from the 1st to today, dashed projected line to month end, shaded low to high band) and a "Next months" view (month end balances across the outlook). Both show the safety buffer as a dashed horizontal line and any simulated scenarios as extra lines. The actual line is derived backwards from the current balance by undoing each day's transactions.

*Simulator*
- **AC-10**: The simulator takes: price (₹1 to ₹1,00,00,000), mode (one time or EMI), and for EMI: tenure (3, 6, 9, 12, 18 or 24 months, required, no default), yearly interest rate (0 to 36%, default 0 for "no cost EMI"), down payment (0 to less than price, default 0), processing fee (0 up to the price, default 0), plus an optional label. Invalid input shows the field error and does not run.
- **AC-11**: One time: the full price leaves the balance today. EMI: down payment and processing fee leave today; principal = price − down payment; monthly instalment = P·r·(1+r)^n / ((1+r)^n − 1) with r = yearly rate / 12 / 100 (P / n when the rate is 0), rounded to the rupee; instalments fall on today's day of the month (clamped to the month's last day) starting next month, for n months. The result shows instalment, total interest = max(0, instalment × n − principal), and total cost = instalment × n + down payment + processing fee (one time: the price).
- **AC-12**: The verdict judges the lowest **expected** projected daily balance from today to the end of the horizon (6 months, or the last instalment month when that is later): **green** if it never drops below the safety buffer, **amber** if it stays at ₹0 or above but dips below the buffer, **red** if it goes below ₹0. The safety buffer is one month of active recurring debits (monthly amounts, weekly ones × 52 / 12). With no recurring debits the buffer is ₹0, so only green or red is possible. The result also shows the lowest balance and its date, the lowest point of the low band (as "in a bad month"), the baseline verdict without the purchase (so "already short before this purchase" is visible), and for EMI the instalment as a % of monthly recurring income, highlighted at 40% or more, or "no regular income detected" when there is none.
- **AC-13**: Up to 3 scenarios can be shown at once, each as a coloured line on the chart and a result card. Nothing about scenarios is stored; reloading the page clears them.

*Dashboard and demo*
- **AC-14**: The dashboard has a Cash Flow card: projected month end balance, its low to high range, a sparkline of this month's actual and projected balance, and the next 2 recurring debits with dates. It links to the Cash Flow page, and shows AC-2 or AC-3's state in short form.
- **AC-15**: Loading demo data, when the user has no saved balance, also saves a starting balance of 1.5 × the first amount of the persona's Income recurring entry (the generator's `monthlyIncome`: ₹27,000 student, ₹1,27,500 young professional, ₹2,10,000 family), `as_of` = the later of now and the newest imported demo transaction. An existing balance is never overwritten.

*Chat*
- **AC-16**: The chat (tools mode, typed or voice, all 6 languages) has two read only tools: `cash_flow_forecast` and `simulate_purchase`. Both accept an optional `balance`: the user's balance right now as stated in chat (same limits as AC-1, no roll forward), used in place of the current balance for that answer only and never stored. Results carry an `assumptions` list (e.g. "assumed 0% interest", "used the balance you gave") that the prompt tells the model to mention; `tenure_months` is required when `mode` is `emi`. With no saved balance and no `balance` argument they return a result telling the model to ask the user for their balance (or point them to the Cash Flow page), not an error; with under 60 days of history they return a result saying so (AC-3). Their numbers equal the page's numbers for the same inputs on the same day.
- **AC-17**: Both tools return "Show your work" evidence: the date ranges used, the balance source (saved or stated in chat), the totals, and one figure per active, non ignored recurring series (query: the series' transaction `ids` plus `from`/`to` spanning its dates) whose transactions open from the evidence panel. Everyday spending appears as a figure without a query. `node src/scripts/checkEvidence.js` passes with calls to both tools in `EXTRA`, each passing an explicit `balance` so the check never passes on an empty `needs_balance` result.
- **AC-18**: `eval/questions.json` gains at least 3 questions for these tools (month end balance, an EMI affordability question, one Hindi voice question), with ground truth from calling the tools directly, and `evalChat.js` runs them. The eval user must reload demo data after this ships (so a balance is saved); older demo users have none.

*Measurement*
- **AC-19**: `node src/scripts/evalForecast.js` (no DB, no LLM) writes `eval/forecast-results.md` with, per persona: recurring detection precision and recall against the generator's labels, and a backtest of the month end forecast (error in ₹ and %, and how often the actual landed inside the low to high band), split into tuning seeds (1 to 5) and test seeds (6 to 10). Per persona and seed it generates 9 months once with `now` at a month end, runs `detectFraud` to flag rows as the app would, then for each of the last 4 months cuts that same dataset at days 5, 15 and 25 and forecasts the month end; the actual month end includes every row (fraud too).

*Rules that hold everywhere*
- **AC-20**: Detection and the everyday spending averages use only **usable** transactions: rows where `is_suspicious` is false (open and confirmed fraud alerts are left out; dismissed ones count). The current balance (AC-1) uses all rows.
- **AC-21**: Every `/api/cashflow` route requires a signed in user and only ever reads or writes that user's rows; the user id comes from the token, never the request.

## Decision

**Chosen option**: Option 2: Explainable rules and averages in one pure backend engine, computed on request.

Recurring detection, the forecast and the purchase simulation are pure functions in `backend-node/src/services/cashflow/` (like `services/fraud/detector.js`), fed by one loader, and shared by the API, the chat tools and the eval script. Only the entered balance and ignored series are stored.

## Feature design

**Module layout** (backend `src/services/cashflow/`):

| File | Owns |
|---|---|
| `recurring.js` | `normalizeMerchant`, `seriesKey(type, merchant)` → `"debit:netflix"`, `detectRecurring(rows, today, ignoredKeys)` → series with `{key, label, type, cadence, amount, occurrences, ids, lastDate, nextDate, late, reason, ignored}` |
| `forecast.js` | `dailySpendModel(rows, recurringIds, today)` (weekday and weekend mean and standard deviation), `projectDays({balance, series, model, from, to, extraFlows})` → daily expected, low, high, `forecast(...)` → headline, daily month view, 6 month outlook, buffer, income |
| `simulate.js` | `emi(P, yearlyRate, n)`, `scenarioFlows(scenario, today)` → dated one off debits, `simulate(forecastInput, scenario)` → projection with the purchase, lowest point, verdict, EMI to income |
| `load.js` | Loads, paged 1,000 rows at a time like `models/Transactions.js`, the user's rows for the last 180 days plus rows after `as_of`, the saved balance and the ignored keys, then calls the pure functions. The only file that touches Supabase |
| `cashflow.test.js` | Unit tests for the pure files, added to `npm test` |

All dates are India time calendar days, reusing `todayIST`, `istDay` and `lastDayOfMonth` from `utils/toolArgs.js`. Amounts are rounded to 2 decimals in results and to the rupee for instalments.

**Data model sketch**:

| Table | Key | Fields | Relationships and constraints |
|---|---|---|---|
| `cash_balances` | `user_id uuid` PK | `amount numeric(14,2) not null check (abs(amount) <= 10000000)`, `as_of timestamptz not null`, `updated_at timestamptz not null default now()` | `user_id` FK → `users.id` on delete cascade. users 1 : 0..1 |
| `recurring_ignores` | `id uuid` PK default `gen_random_uuid()` | `user_id uuid not null`, `series_key text not null check (series_key ~ '^(debit\|credit):[a-z ]{1,80}$')`, `label text not null check (char_length(label) <= 120)`, `created_at timestamptz not null default now()` | `user_id` FK → `users.id` on delete cascade; unique `(user_id, series_key)`. users 1 : N |

The migration goes in a new section 10 of `schema.sql`, safe to re-run (`create table if not exists`), like section 9. Series, forecasts and scenarios are derived on every request, never stored.

**State transitions**: a detected series is `active` or `inactive` (AC-4, derived from dates), and independently `ignored` or not (a `recurring_ignores` row exists). An item in the current month is `upcoming` → `seen` when an occurrence arrives, or `upcoming` → `late` after its due date → `skipped` 7 days after due date (AC-7). No stored state machine.

**API surface** (new `routes/cashflowRoutes.js`, mounted at `/api/cashflow`, every route behind `protect`):

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/cashflow/forecast` | GET | none | `{status: "ok" \| "no_balance" \| "not_enough_history", balance: {amount, asOf, current} \| null, historyDays, recurring[], ignored[], monthEnd: {date, expected, low, high}, daily[{date, actual?, expected?, low?, high?}], monthly[{month, expected, low, high}], buffer, monthlyIncome, verdict, lowest: {date, balance, lowBand}}` (`verdict`/`lowest` = the AC-12 rule with no purchase, over 6 months; feeds the headline chip) (fields after `historyDays` only when `ok`; `no_balance` is checked before `not_enough_history`) | bearer | 401 |
| `/api/cashflow/balance` | PUT | `amount: number (req)` | `{amount, asOf, current}` | bearer | 400 invalid amount |
| `/api/cashflow/simulate` | POST | `scenarios: [{label?: string, price: number, mode: "one_time" \| "emi", tenureMonths?: 3\|6\|9\|12\|18\|24, annualRate?: number, downPayment?: number, processingFee?: number}]` (1 to 3) | `{baseline: {verdict, lowest: {date, balance}}, buffer, monthlyIncome, scenarios[{label, emi?, totalInterest?, totalCost, verdict, lowest, emiToIncome?, monthly[], daily[]}]}` | bearer | 400 invalid scenario (field named), 409 `no_balance` or `not_enough_history` |
| `/api/cashflow/ignores` | POST | `seriesKey: string (req)`, `label: string (req)` | 201 `{seriesKey, label}` (upsert, repeat is a no op returning the same) | bearer | 400 bad key |
| `/api/cashflow/ignores/:key` | DELETE | path `key` | 204 (also when nothing to delete) | bearer | 400 bad key |

Chat tools (in `utils/financeTools.js`, read only, `userId` injected, bad args return `{error}`):

| Tool | Args | Result to the model |
|---|---|---|
| `cash_flow_forecast` | `balance?: number` | current balance and its source, month end expected/low/high, next 5 recurring items, 6 month outlook, buffer; or `{needs_balance: true, message}` |
| `simulate_purchase` | `price` (req), `mode` (req), `tenure_months?`, `annual_rate?`, `down_payment?`, `processing_fee?`, `balance?` | instalment, total interest, total cost, verdict, lowest balance and date, baseline verdict, EMI to income %; or `{needs_balance: true, message}` |

`TOOL_STATUS` labels: "Forecasting your cash flow", "Checking if you can afford it". `aiService.js` tools prompt gains two lines: use `simulate_purchase` for affordability questions (one call per option when the user compares), and pass `balance` only when the user stated their balance in this conversation, never a guessed one.

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| Save balance | `amount` | request body |
| Save balance | `as_of` | server clock at save time (`now()`) |
| Any forecast | today, month end, weekday/weekend | `todayIST()` and India time calendar (`utils/toolArgs.js`) |
| Any forecast | current balance | `cash_balances.amount` + Σ credits − Σ debits of `transactions` after `as_of` and not after now, date only rows by India time date (AC-1), all rows; or the chat `balance` argument as is |
| Any forecast | verdict and lowest point with no purchase | AC-12 rule over the 6 month daily projection |
| Any forecast | usable rows | `transactions` of the user in the last 180 days with `is_suspicious = false` |
| Any forecast | history days (AC-3) | today − date of the user's earliest usable transaction (one `min(timestamp)` query) |
| Detection | series, cadence, expected amount, next date, reason | derived from usable rows by `recurring.js` rules (AC-4) |
| Detection | ignored flag | `recurring_ignores.series_key` |
| Detection | label shown | merchant (else name) of the series' latest occurrence |
| Detection | fixed or variable, next date, seen or late | AC-4 and AC-7 rules over the series' dates and amounts |
| Ignored list | key, label | `recurring_ignores` rows (not the detected series) |
| Chat tools | `assumptions` | defaults the tool applied (rate 0%, down payment 0, fee 0, balance from chat) |
| Forecast | everyday spending mean and spread | usable debits of the last 90 complete days not in an active, non ignored series |
| Forecast | buffer | Σ monthly equivalent of active, non ignored recurring debits |
| Forecast | monthly income (EMI %) | Σ monthly equivalent of active, non ignored recurring credits; null when 0 |
| Chart "actual" line | balance at the end of each past day this month | current balance minus the net of all transactions after that day |
| Simulate | instalment, interest, cost, dated debits | request scenario + `simulate.js` formula (AC-11); instalment day = today's IST day of month, clamped |
| Simulate | horizon end | max(6 months, last instalment month) |
| Simulate | verdict, lowest point | minimum of the daily projection over the horizon vs buffer and ₹0 (AC-12) |
| Demo load | starting balance | 1.5 × persona monthly income, from a new `demoStartingBalance(persona)` export in `demoData.js` |
| Demo load | its `as_of` | later of now and the newest generated demo `timestamp` |
| Evidence | per series figure | the series' transaction `ids` (≤ 50, the existing evidence `ids` query) |
| Eval | ground truth recurring rows | new `isRecurring` and `recurringKey` labels on generated demo rows (ignored by the import, like `isFraud`) |

**Key invariants**:
- Every query filters by `user_id` from the token (RLS is bypassed by the service role key).
- The current balance always uses all rows; detection and averages never use flagged rows (AC-20).
- A transaction belongs to at most one series, and a row in an active, non ignored series is never also counted as everyday spending (no double counting). Ignored series rows go back to everyday spending.
- The page, the dashboard card and the chat tools call the same `load.js` + pure functions, so the same inputs on the same day give the same numbers.
- Nothing computed is stored; the only writes are `cash_balances` and `recurring_ignores`.
- Simulation never writes anything.

**Security model**: All data is the signed in user's own. `/api/cashflow/*` uses `protect`; the user id is `req.user.id`. The chat tools get `userId` from the server. The chat `balance` argument is used for one answer and never saved. The balance is personal financial data but no new compliance scope applies (a college project with demo and sandbox data); no extra audit log beyond `updated_at`, since the balance is the user's own note, not a money movement. No new public endpoint, so no new rate limit.

**Configuration required**: none. No new env vars or services. `recharts` (already installed) draws the charts.

**Frontend** (`frontend/`):
- `app/(root)/cash-flow/page.tsx` in `PageShell`, added to the `proxy.ts` `matcher` (`/cash-flow/:path*`) and to the `Sidebar` nav.
- Sections top to bottom: (1) headline: current balance (with edit), projected month end, low to high range, baseline verdict chip; (2) forecast chart with the This month / Next months toggle (AC-9); (3) "Can I afford this?" form and up to 3 scenario result cards (AC-10 to AC-13); (4) recurring list with Ignore, plus collapsed Ignored list with Restore (AC-5).
- `components/cashflow/` (`BalanceForm`, `ForecastChart`, `Simulator`, `ScenarioCard`, `RecurringList`), `lib/useCashFlow.ts` (fetch forecast, save balance, ignore, restore, simulate), `types/cashflow.ts`, `components/dashboard/CashFlowCard.tsx`.
- Palette tokens and `fmt` / `fmtCompact` per `frontend/AGENTS.md`; verdict colours from the existing tokens (green fill `bg-brand`, amber and red as defined for fraud alerts). Loading, empty (AC-2, AC-3) and error states on page and card. Scenario colours stay distinct from the actual and projected lines.

**Critical test scenarios**:
- Happy path: young_professional demo load → balance auto set → page shows salary, rent, Netflix and the rest of the persona's recurring items, a month end figure with a range, and a ₹60,000 phone on 12 months at 0% gives an instalment of ₹5,000 and a verdict, verifies **AC-4**, **AC-6**, **AC-11**, **AC-12**, **AC-15**
- Balance roll forward: save ₹50,000, then import a ₹2,000 debit dated after `as_of` → current balance ₹48,000; a debit dated before `as_of` changes nothing, verifies **AC-1**
- EMI math: ₹60,000, 12 months, 14% → instalment ₹5,387, total interest ₹4,644; 0% → ₹5,000 and ₹0; ₹10,000 over 3 months at 0% → ₹3,333 and interest ₹0 (never negative), verifies **AC-11**
- Variable bill: family persona's Tata Power (₹2,500 to ₹4,600) is detected as a variable monthly series; a rent rising 20% in month 5 stays one series and its expected amount follows the rise, verifies **AC-4**
- Late bill: rent due on the 3rd, today the 9th, not paid → counted and shown late; today the 11th → skipped, verifies **AC-7**
- Ignore: ignore a series → it leaves the list, buffer and income change, its rows raise the everyday average; restore → back as before, verifies **AC-5**
- Flagged rows: an open fraud alert of ₹40,000 does not change the daily average but does lower the current balance, verifies **AC-20**, **AC-1**
- Edge: no balance → page shows only the form and `/simulate` returns 409; 40 days of history → "Need about 2 months", verifies **AC-2**, **AC-3**
- Validation: tenure 7, down payment ≥ price, 4 scenarios → 400 naming the field, verifies **AC-10**
- Chat: "Can I afford a ₹60,000 phone on 12 month EMI?" in Hindi by voice → answer in Hindi with the same instalment and verdict as the page, Show your work opens the rent series, verifies **AC-16**, **AC-17**, **AC-18**
- Auth/permission: requests without a token get 401; user B's ignore never hides user A's series, verifies **AC-21**

## Build plan

No build approach is recorded for this project, so this assumes Tracer Bullet: a thin end to end thread first, then each slice thickens it.

1. [x] Add section 10 to `schema.sql` (`cash_balances`, `recurring_ignores`) and apply it in the Supabase SQL editor, satisfies **AC-1**, **AC-5**
2. [x] Pure core with unit tests: `recurring.js` (normalize, series rules, active, late and skipped), `forecast.js` (daily spend model, projection, band, buffer, income), `simulate.js` (EMI, scenario flows, verdict); extend `npm test` to run `cashflow.test.js`, satisfies **AC-4**, **AC-6**, **AC-7**, **AC-8**, **AC-11**, **AC-12**, **AC-20**
3. [x] Thin thread: `load.js`, `GET /forecast`, `PUT /balance`, mount `/api/cashflow` with `protect`; Cash Flow page (route, proxy matcher, sidebar) with the balance form, the blocked state, the not enough history state and the headline numbers, satisfies **AC-1**, **AC-2**, **AC-3**, **AC-6**, **AC-21**
4. [x] Forecast chart: This month (actual, projected, band) and Next months views with the buffer line, satisfies **AC-8**, **AC-9**
5. [x] Recurring list with reasons, `POST /ignores`, `DELETE /ignores/:key`, Ignored list with Restore, satisfies **AC-5**, **AC-7**
6. [x] `POST /simulate` and the simulator: form with validation, up to 3 scenario cards and chart overlays, baseline verdict, EMI to income, satisfies **AC-10**, **AC-11**, **AC-12**, **AC-13**
7. [x] Dashboard `CashFlowCard` and the demo starting balance (`demoStartingBalance`, set in `POST /api/transactions/demo` when none is saved), satisfies **AC-14**, **AC-15**
8. Chat: `cash_flow_forecast` and `simulate_purchase` handlers with evidence, schemas, `TOOL_STATUS` and `TOOL_TITLE`, prompt lines in `aiService.js`, `EXTRA` calls in `checkEvidence.js`, 3 or more `eval/questions.json` entries; run `checkEvidence.js` and `evalChat.js --only` on them, satisfies **AC-16**, **AC-17**, **AC-18**
9. [x] Eval: `isRecurring` / `recurringKey` labels in `demoData.js`, `src/scripts/evalForecast.js` (runs `detectFraud` first so flagged rows match the app, then detection precision and recall and the month end backtest at cut days 5, 15 and 25 on tuning and test seeds), writes `eval/forecast-results.md`; tune the 15% tolerance and band width on tuning seeds only, satisfies **AC-19**, **AC-4**, **AC-6**

## Consequences

**Positive**:
- A visual, explainable feature: every recurring item says why it was found, every verdict shows the lowest point and the buffer it was judged against.
- One engine for page, dashboard, chat and eval, so numbers never disagree and the eval measures exactly what users see.
- Fits the existing chat pattern (read only tools, evidence, voice, 6 languages) with no new action type and no new service.
- Measured results (detection precision and recall, forecast error, band coverage) for the project report.

**Negative / tradeoffs**:
- The forecast is only as right as the balance the user typed; a wrong entry shifts every figure. The page shows `as_of` so it is easy to spot and fix.
- Leaving out all flagged rows (your choice) means a false fraud alarm on a real bill, say rent, hides that bill from detection until the alert is dismissed. Dismissing it on the Fraud page fixes it.
- Plain averages ignore trends: the demo data's 3% monthly spending drift will show up as a small, steady underestimate, which the backtest will report rather than hide.
- Rules miss irregular bills (yearly insurance, quarterly fees, bills that change merchant name); the 180 day window cannot see yearly ones at all.
- Computed on every request: fine for a few thousand rows per user, would need caching only at much larger volumes.
- Late bill rule can briefly double count if a bill arrives under a different merchant name.

**Neutral**:
- A manual `schema.sql` migration (section 10) must be applied before the backend runs the new routes.
- `npm test` grows from the fraud tests to include the cash flow tests.
- New AGENTS.md lines are owed for `services/cashflow/`, the new routes, page and tools (left to `/sync`).

## Follow-up

- [ ] After building, run `/sync` so root `AGENTS.md` (Commands: `evalForecast.js`; Database: section 10; Chat: the two tools; Auth: `/api/cashflow` in the `protect` list) and `frontend/AGENTS.md` (Cash Flow page, `useCashFlow`) describe it.
- [ ] Possible later: show which savings goals a purchase puts at risk, and add a user set buffer or manual recurring items if the demo feedback asks for them.
- [ ] Bill date markers on the chart were left out of this scope; easy to add later from the `recurring` list.
