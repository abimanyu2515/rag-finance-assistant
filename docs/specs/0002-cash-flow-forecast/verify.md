# Verify: Cash flow forecast · spec 0002 · updated 2026-12-21
_Steps derived from spec 0002 acceptance criteria and its Value sourcing table. `/check verify` runs these; `/test` locks the durable ones._

Before you start: section 10 of `schema.sql` is applied (done on 2026-12-21), the backend and frontend are running, and you are signed in. Steps marked *(fresh user)* are easiest with a new account.

## UI / manual
- [ ] *(fresh user)* Open `/cash-flow` with no saved balance → only the short explanation and the balance form, no chart, simulator or list → AC-2
- [ ] On the dashboard with no saved balance → the Cash Flow card shows "Set your balance" and links to `/cash-flow` → AC-2, AC-14
- [ ] Save a balance with fewer than 60 days of transactions → "Need about 2 months of transactions to forecast" plus the demo data menu; no forecast, chart or simulator → AC-3
- [ ] Type `abc`, `12.345` and `20000000` into the balance form → a field error each time, nothing saved → AC-1
- [ ] Type `-1500` → saved; the headline shows −₹1,500.00 in red → AC-1
- [ ] *(fresh user)* Load the young_professional demo data → the toast says "starting balance set for Cash Flow"; `/cash-flow` shows ₹1,27,500 as the balance you entered → AC-15
- [ ] Load demo data again on the same account → the saved balance is unchanged → AC-15
- [ ] Regular payments lists the salary, Rent - Landlord (NEFT), Airtel Postpaid, BESCOM Electricity (amount varies), Zerodha Coin SIP and Netflix, each with an amount, a next date and a reason like "6 times, about every 30 days, amount steady" → AC-4, AC-5
- [ ] Headline: the expected balance on the last day of this month plus a likely low to high range; the 6 month chip shows a verdict with the lowest point and the buffer → AC-6, AC-12
- [ ] Chart, This month: solid actual line from the 1st to today, dashed expected line to month end, shaded band, dashed buffer line → AC-9
- [ ] Chart, Next months: 6 month end points after "Today", with the band and the buffer line → AC-8, AC-9
- [ ] Ignore Netflix → it leaves the list and appears under a collapsed "Ignored (1)"; the buffer in the headline falls by ₹649 → AC-5
- [ ] Reload the page → Netflix is still ignored → AC-5
- [ ] Restore Netflix → back in the list; buffer and month end figure back to their earlier values → AC-5
- [ ] Simulator: ₹60,000, On EMI, 12 months, empty interest → instalment ₹5,000, total interest ₹0, total cost ₹60,000, a verdict, the lowest point and its date, "in a bad month", and the instalment as a % of income → AC-10, AC-11, AC-12
- [ ] Same with 14% interest → instalment ₹5,387, total interest ₹4,644 → AC-11
- [ ] Submit EMI with no tenure → "Choose how many months"; down payment equal to the price → a field error; nothing runs → AC-10
- [ ] Add 3 scenarios → 3 coloured lines on the chart and 3 cards; the Check it button is disabled with a note → AC-13
- [ ] Reload → the scenarios are gone → AC-13
- [ ] Dashboard Cash Flow card: month end figure, range, sparkline, the next 2 bills with dates, Open link → AC-14
- [ ] Switch to dark mode → chart lines, band, scenario colours and verdict chips all stay readable → design

## Commands
- [ ] `cd backend-node && npm test` → 30 tests pass (fraud plus cash flow) → AC-4, AC-6, AC-7, AC-11, AC-12, AC-20
- [ ] `curl -i localhost:5000/api/cashflow/forecast` (no token) → 401; same for PUT `/balance`, POST `/simulate`, POST `/ignores`, DELETE `/ignores/debit:netflix` → AC-21
- [ ] With a token: `PUT /api/cashflow/balance {"amount": "abc"}` → 400 with `field: "amount"` → AC-1
- [ ] With a token: `POST /api/cashflow/simulate` with 4 scenarios → 400 `field: "scenarios"`; tenure 7 → 400 `field: "tenureMonths"` → AC-10
- [ ] With a token and no saved balance: `POST /api/cashflow/simulate` → 409 `no_balance` → AC-2
- [ ] Two users: user B ignores `debit:netflix` → user A's Netflix still shows → AC-21
- [ ] `node src/scripts/checkEvidence.js --email <demo user>` → both cash flow calls in `EXTRA` pass, every regular payment figure opens its transactions → AC-17
- [ ] `node src/scripts/evalChat.js --email <young_professional demo user> --only 35,36,37,38` → numbers match the tools; question 38 is answered in Hindi → AC-16, AC-18
- [ ] `node src/scripts/evalForecast.js` → writes `eval/forecast-results.md` with precision, recall, MAE, bias and band coverage for tuning seeds 1 to 5 and test seeds 6 to 10 → AC-19

## Value sourcing (each value's source, and the edge that breaks it)
- [ ] Balance `amount`: save ₹50,000 → `cash_balances.amount` is 50000 (Supabase) → request body
- [ ] Balance `as_of`: save, check `cash_balances.as_of` ≈ the moment you saved, not a transaction date → server clock
- [ ] Current balance roll forward: save ₹50,000, then add a ₹2,000 debit stamped after `as_of` → current ₹48,000; a debit stamped before `as_of` → no change; a debit stamped tomorrow → no change until tomorrow → AC-1
- [ ] Date only rows: a Plaid row stamped `YYYY-MM-DDT00:00:00Z` on the same India date as `as_of` → not counted; on the next date → counted → AC-1
- [ ] Today and month end in India time: between 18:30 and 23:59 UTC on the last day of a month, the headline already names the next month's end → `todayIST()`
- [ ] Usable rows: an open fraud alert of ₹40,000 → current balance drops ₹40,000 but the weekday and weekend averages in the chart subtitle don't change; dismiss it → the averages rise → AC-20
- [ ] History days: the 60 day gate counts from the earliest usable (not flagged) transaction → AC-3
- [ ] Series label: the label is the merchant of the latest occurrence (rename one row's merchant only in letter case → still one series)
- [ ] Ignored list: delete the series' transactions after ignoring → it still shows under Ignored with Restore (from `recurring_ignores`) → AC-5
- [ ] Late bill: with rent due on the 3rd and not paid, on the 9th it shows "Late, was due 3 Dec" and lands tomorrow in the projection; on the 11th it's skipped → AC-7
- [ ] Buffer and income: buffer = sum of monthly recurring debits (weekly × 52 / 12); with no recurring credits the EMI card says "No regular income detected" → AC-12
- [ ] Actual line: the actual value on the 1st equals today's balance minus this month's net since the end of the 1st → AC-9
- [ ] Instalment day: run the simulator on the 31st → instalments fall on the 28th or 29th in February, the 30th in 30 day months → AC-11
- [ ] Horizon: a 24 month EMI is judged until the last instalment month (card "judged until" in the chat result) → AC-12
- [ ] Demo starting balance: student ₹27,000, young_professional ₹1,27,500, family ₹2,10,000 → `demoStartingBalance`
- [ ] Chat `assumptions`: "Can I afford a ₹60,000 phone on 12 month EMI?" → the answer mentions 0% interest, no down payment and no fee were assumed → AC-16
- [ ] Chat stated balance: "I have ₹30,000 in my account, can I afford a ₹20,000 laptop?" → the result uses ₹30,000 with source `stated`; the saved balance in Supabase doesn't change → AC-16
- [ ] Chat with no saved balance: "How much will I have at month end?" → the assistant asks for your balance or points to the Cash Flow page, no error → AC-16
- [ ] Chat equals page: the same EMI on the same day → same instalment, verdict and lowest point in chat and on the page → AC-16
- [ ] Show your work: open a regular payment figure (e.g. rent) → its transactions load; Everyday spending shows totals without an open arrow → AC-17

## Acceptance criteria coverage
- AC-1 balance form, roll forward, date only rows · AC-2 no balance page, card, 409 · AC-3 under 60 days · AC-4 demo series, npm test · AC-5 ignore, reload, restore, ignored list source · AC-6 headline, month end range · AC-7 late and skipped · AC-8 Next months · AC-9 chart views, actual line · AC-10 simulator validation, 400s · AC-11 EMI maths, instalment day · AC-12 verdicts, buffer, income, horizon · AC-13 3 scenarios, reload clears · AC-14 dashboard card · AC-15 demo starting balance · AC-16 chat tools, assumptions, stated balance · AC-17 evidence, checkEvidence · AC-18 evalChat questions 35 to 38 · AC-19 evalForecast · AC-20 flagged rows · AC-21 401s, two users
