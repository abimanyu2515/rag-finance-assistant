# Cash flow forecast

## Overview

Finds the user's recurring payments with explainable rules, predicts the bank balance at the end of the month (expected figure plus an 80% low to high band, and a 6 month outlook), and simulates a purchase ("can I afford a ₹60,000 phone on 12 month EMI?"). Everything is computed on request by one engine, shared by the Cash Flow page, the dashboard card, two chat tools and the offline eval. The full contract is spec [0002](../../../../docs/specs/0002-cash-flow-forecast/index.md); its AC numbers are referenced in the code.

## Key files

| File | Owns |
|---|---|
| `recurring.js` | `normalizeMerchant`, `seriesKey` (`"debit:netflix"`), `detectRecurring`: series from the last 180 days, weekly or monthly, fixed or variable amounts, active or not, ignored or not |
| `forecast.js` | Everyday spending model (weekday and weekend mean and spread over 90 days), `projectDays`, `currentBalance`, `forecast` (month end, daily line, monthly outlook, buffer, income, verdict) |
| `simulate.js` | `emi`, scenario validation (`validateScenario`, `ScenarioError`), `simulate`: purchase flows on top of the projection, lowest point, verdict |
| `days.js` | IST calendar day helpers (`addDays`, `daysBetween`, `clampedDay`, `eachDay`, ...) on top of `utils/toolArgs.js` |
| `load.js` | The only file that touches the database: loads balance, ignores and transactions, runs the pure engine. `loadCashFlow`, `forecastView` (the API shape), `simulateLoaded`, `parseBalance` |
| `chatTools.js` | `cash_flow_forecast` and `simulate_purchase` handlers (registered in `utils/financeTools.js`), with "Show your work" evidence |
| `cashflow.test.js` | Unit tests for the pure files, part of `npm test` |

Around it: `models/CashFlow.js` (the `cash_balances` and `recurring_ignores` tables, schema section 10), `routes/cashflowRoutes.js` (`/api/cashflow/forecast`, `balance`, `simulate`, `ignores`, all `protect`), and `scripts/evalForecast.js` (writes `eval/forecast-results.md`).

## Commands

- `npm test` runs `cashflow.test.js` with the fraud tests.
- `node src/scripts/evalForecast.js` (no DB, no LLM) measures recurring detection precision and recall and backtests the month end forecast per demo persona. Run it after changing anything here or in `demoData.js`. Tune on seeds 1 to 5 only; seeds 6 to 10 are the test.

## Conventions

- Keep the engine pure: only `load.js` reads data. The page, the dashboard card, the chat tools and the eval all go through the same functions, so the same inputs on the same day give the same numbers (AC-16).
- Only two things are stored: the balance the user typed (`cash_balances`, with `as_of`) and the series they hid (`recurring_ignores`). Series, forecasts and scenarios are derived on every request; scenarios are never saved.
- Current balance = saved amount plus credits minus debits of every row after `as_of` and not after now, flagged rows included (that money really moved). Detection and the spending averages use only usable rows (`isSuspicious` false). Don't mix the two sets up (AC-1, AC-20).
- All days are IST calendar dates. Rows stored at exactly 00:00 UTC are date only (Plaid) and count by their IST date.
- A balance stated in chat (`balance` tool argument) is used for that answer only and never saved. No saved balance and no stated one gives `needs_balance`, not an error.
- Demo import saves a starting balance (`demoStartingBalance`, 1.5 × monthly income) only when the user has none (`saveBalanceIfMissing`).
- Tuning constants live at the top of each file (`WINDOW_DAYS`, `FIXED_TOLERANCE`, `VARIABLE_TOLERANCE`, `LATE_DAYS`, `SPEND_WINDOW_DAYS`, `BAND_Z`, `MIN_HISTORY_DAYS`). Change them only with a fresh `evalForecast.js` run.

## Gotchas

- Under 60 days of usable history (`MIN_HISTORY_DAYS`) there is no forecast: the API returns `not_enough_history` and the tools say so. `no_balance` is checked first.
- `seriesKey` must match `SERIES_KEY_RE` (`^(debit|credit):[a-z ]{1,80}$`), and the same check exists in `schema.sql`. Change both together.
- `demoData.js` imports `seriesKey` to label recurring demo rows for the eval, so changing the merchant normalization changes the eval's ground truth.
- Without schema section 10 applied, `models/CashFlow.js` throws a clear "run section 10" error.
- Changing a tool's result or evidence means running `node src/scripts/checkEvidence.js` (both tools are in `EXTRA`, with an explicit `balance`).
