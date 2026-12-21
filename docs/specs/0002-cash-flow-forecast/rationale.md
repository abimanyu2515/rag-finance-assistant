# 0002. Cash flow forecast: rationale

The decision record behind [index.md](index.md). `/develop` builds from `index.md`; this file explains why.

## Context

The app shows what already happened (spending by category, budgets, fraud alerts) but nothing about what is coming. A user cannot tell whether they will end the month short, and cannot test a big purchase before making it. For a final year project judged by examiners, the feature also has to be visual, easy to grasp in a short demo, and measurable, the way the fraud detector already has an eval with precision and recall.

The data has real limits. The app stores no bank balance: transactions are credits and debits only, and the dashboard's "balance" is income minus spending for a range. Demo data covers about 6 months and Plaid Sandbox history is similar, so anything needing years of data is out. The demo personas do contain clean recurring items (salary, rent, subscriptions, a home loan EMI, an insurance premium) plus everyday spending that drifts up about 3% a month, injected fraud, and occasional big purchases.

The existing architecture sets the shape: an Express backend that must filter every query by `user_id` (service role key, no RLS), a chat that answers through read only tools returning "Show your work" evidence, pure and seeded logic for anything evaluated offline (`services/fraud/detector.js` shared by the app and `evalFraud.js`), and Next.js pages that call the backend with the user's token. There are about two months until the review, with the report and rehearsal still to fit in.

Without this decision the feature would either be a front end only chart with numbers that differ from what the chat says, or a model heavy forecast that cannot be explained or measured in the time left.

## Options considered

### Option 1: Browser side forecast from loaded transactions

Compute recurring items and the projection in the frontend from the transactions the dashboard already fetches, with a balance kept in local storage.

**Pros**:
- No backend work, no migration, fastest to show something.
- Instant recompute while typing in the simulator.

**Cons**:
- The shared hook loads only the latest 100 rows, far too few for 180 days of detection; loading everything to the browser is wasteful.
- The chat tools and the eval script would need a second copy of the logic in the backend, so page and chat numbers could drift apart.
- A balance in local storage is lost across devices and cannot roll forward from Plaid syncs on the server.

### Option 2: Explainable rules and averages in one pure backend engine, computed on request (chosen)

Rule based recurring detection (same merchant, steady gap, steady amount, at least 3 times), weekday and weekend everyday spending averages with an 80% band, the standard EMI formula, and a traffic light verdict on the lowest projected balance. Pure functions in `services/cashflow/`, one loader, results computed on each request. Two small tables: the entered balance and ignored series.

**Pros**:
- Every number can be explained in one sentence, which is what examiners and users need.
- One engine serves the page, dashboard, chat tools and eval, so they always agree.
- Pure and deterministic, so it is unit tested and backtested offline like the fraud detector.
- Nothing derived is stored, so nothing goes stale after an import, a review or an ignore.

**Cons**:
- Averages ignore trend and seasonality, so the forecast lags rising spending.
- Rules miss irregular or yearly bills and merchants whose name changes.
- Recomputes on every request (cheap at this data size, but not free).

### Option 3: Statistical time series model

Fit a time series model per user (exponential smoothing or a regression with trend and weekly seasonality) for everyday spending, and cluster transactions by merchant, amount and gap to find recurring items.

**Pros**:
- Captures the upward drift and weekly patterns, so likely lower error on the demo data.
- Can find messier recurring patterns the rules miss.

**Cons**:
- Harder to explain in a demo ("the model says so"), and clustering results are hard to justify item by item.
- Six months of history is thin for fitting trend plus seasonality; results swing per user.
- More tuning and more to get wrong in two months, competing with the report.

### Option 4: Stored series refreshed on import

Same rules as Option 2, but detected series are saved to a table and recomputed inside `importTransactions`, like fraud scores.

**Pros**:
- Faster reads; the forecast endpoint only sums stored rows.
- Series could carry stable ids for later features.

**Cons**:
- Another stored value that must be refreshed on every import, delete, fraud review and ignore, or it goes stale.
- More schema and more failure handling for no measured performance problem.

## Rationale

Option 2 fits the forces best. The audience needs to understand the answer in seconds, and rules plus averages give each figure a plain reason ("6 times, about every 30 days", "lowest point ₹8,200 on 3 March, below your ₹23,000 buffer"). The fraud feature already proved the pattern of a pure, seeded engine shared by the app and an offline eval, so the same shape here gives measured accuracy for the report with little new machinery, and the chat tools reuse it so page, card and chat agree to the rupee.

Option 3 would probably score a little better on the drifting demo data, but six months is thin for a trend model and its output is hard to justify in a viva. The backtest in Option 2 will show the drift as a small, honest bias, which is itself a good discussion point; a trend term can be added later if the numbers ask for it. Option 1 fails the moment the chat needs the same numbers, and the 100 row hook cannot see enough history. Option 4 adds stored state that every import, review and ignore would have to keep in sync, to solve a speed problem nobody has measured: a user has a few thousand rows, which the backend reads and processes in milliseconds.

The balance is typed in because nothing in the data can produce it reliably: summing all history is wrong whenever history is partial, and a month surplus alone gives no cushion to judge "can I afford it" against. Storing `as_of` and rolling forward with transaction timestamps keeps it right after a Plaid sync or a demo load, and using timestamps (not insert time) means loading 6 months of past demo rows after saving a balance does not wrongly subtract them. The current balance uses all rows because flagged money really left the account, while detection and averages leave flagged rows out, as you chose, so a fraud spike does not inflate everyday spending. The tradeoff you accepted is that a false alarm on a real bill hides it until dismissed; this is called out in Consequences.

Smaller calls made while writing, with the runner up:
- **Band**: 80% band from per day standard deviations summed over the remaining days (runner up: percentiles of past month totals, too few months to be stable).
- **Detection thresholds**: at least 3 occurrences, weekly 6 to 8 days or monthly 26 to 35 days median gap, 75% of gaps in range, active within cadence plus 10 days (runner up: 2 occurrences, which would flag many coincidences). Amounts: 80% within 15% for a fixed bill, 80% within 50% for a variable one, because the demo electricity bills swing about 2× month to month and a single strict tolerance would never find them; the 80% share keeps a price rise from deleting a series. The tolerances and the band width are tuned on tuning seeds only.
- **60 day gate kept** (cross check suggested 90): a monthly bill may need about 62 days to appear 3 times, so between 60 and 90 days the page can show few or no bills; it says "No regular bills found yet" instead of hiding the page, so newer Plaid sandbox users still get a forecast.
- **Verdict on the daily series, not month ends**: an intra month dip (rent before salary) is exactly what makes a purchase risky; month end figures would hide it (runner up: month end only, simpler but misleading).
- **Projection starts tomorrow**: today's transactions are already in the current balance; counting today again would double count (runner up: prorate today, more complex for a rounding level gain).
- **Evidence per series by transaction `ids`**: reuses the existing evidence `ids` query, so `checkEvidence.js` can verify sums exactly (runner up: merchant filter, which breaks when normalization merges name variants).
- **Demo balance of 1.5 months of income**: big enough that a ₹60,000 purchase is a real question for the student (amber or red) and comfortable for the family persona (green), so the demo shows all three verdict colours across personas (runner up: a fixed ₹50,000 for all, which makes the family persona look poor).
- **Eval runs `detectFraud` first**: the app leaves flagged rows out, so the eval must too, or it measures a different engine (runner up: drop rows labelled `isFraud`, which uses ground truth the app never has).
