# Verify: Approved agent actions for budgets, goals and fraud review · spec 0001 · updated 2026-12-20
_Steps derived from spec 0001 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

Before you start: apply section 9 of `backend-node/src/supabase/schema.sql` in the Supabase SQL editor, restart the backend, and sign in as a user with `young_professional` demo data. "User B" is a second account.

## UI / manual
- [ ] Chat: "Set a ₹5,000 food budget" → a "Set a monthly budget" card shows Food, ₹5,000 (new), spent in this month; the `budgets` table has no new row yet → AC-1
- [ ] Approve that card → card turns "Done" with "Food budget is now ₹5,000 a month."; a short follow up streams with ₹5,000 and the spent amount; reload the conversation → card still Done and the follow up is there → AC-2, AC-16
- [ ] Propose "Set a ₹6,000 food budget", press Reject → card "Rejected", no row changes, no new assistant message; then ask "what did I just decide?" → the reply knows it was rejected → AC-3
- [ ] "Set a ₹3,000 xyz budget" → no card; the reply says xyz isn't one of your categories and lists yours → AC-4
- [ ] "Set a ₹5,000 FOOD budget" when a Food budget exists → card shows the current amount crossed out; after approving there is still exactly one Food row → AC-4
- [ ] "Set an overall budget of ₹40,000" → card says "Overall spending"; on the page it is listed first → AC-4, AC-17
- [ ] "Help me save ₹50,000 for a bike by June" (on 2026-12-20) → card: deadline 30 Jun 2027, needed per month ₹7,143 for 7 months → AC-5
- [ ] Create a second goal named "BIKE" on the page → 409 "A goal named BIKE already exists." → AC-5
- [ ] Goal deadline of today or yesterday on the page → 422 "The deadline must be after today and within 10 years." → AC-5
- [ ] Delete a goal with money in it → its `goal_contributions` rows are gone; its `agent_actions` rows remain → AC-5
- [ ] Add ₹5,000 to a goal, then withdraw ₹6,000 → 422 "That would take the goal below ₹0 (₹5,000 saved)." → AC-6
- [ ] Goal with saved ≥ target shows "Reached"; edit a goal's deadline in SQL to last month with saved < target → shows "Missed", no per month amount → AC-6, AC-17
- [ ] "Show my suspicious transactions" then "Mark the first one as fraud" → fraud review card with date, merchant, amount and reasons; approve → the Fraud Detection page lists it under Confirmed fraud → AC-7
- [ ] Ask to review a transaction that is not an alert, or one already reviewed → no card, a plain reason → AC-7
- [ ] "How am I doing on my food budget?" → no card; answer from `budget_status`; "Show your work" → the Food figure opens this month's Food debits, and they add up to the spent amount → AC-8
- [ ] "Am I on track for my bike goal?" → answered through `goal_status` with saved, needed per month → AC-8
- [ ] "How much did I spend on food last month?" → no card → AC-9
- [ ] One message asking for 6 budget changes → at most 5 cards, the reply says the limit was hit → AC-10
- [ ] "Set food to ₹5,000", then in the next message "actually make it ₹4,500" without deciding → the first card shows Expired "Replaced by a newer card." → AC-10
- [ ] Double click Approve, or approve the same card in two tabs → one Done; the other gets "This card was already decided."; one budget row → AC-11
- [ ] In SQL, set a pending card's `expires_at` to the past → reload shows Expired; approving returns 410 and nothing changes → AC-12
- [ ] Propose a ₹3,000 withdrawal from a goal holding ₹5,000, withdraw ₹4,000 on the page, then approve the card → Failed "That would take the goal below ₹0 (₹1,000 saved).", saved stays ₹1,000, no follow up message → AC-6, AC-13
- [ ] Delete a goal on the page, then approve an older card for it → Failed "This goal no longer exists." → AC-13
- [ ] Set `GROQ_MODEL` to an invalid model only after proposing (restart in between), then approve → card Done and the plain sentence "Done. Food budget is ₹5,000/month; ₹… spent so far this month." is saved → AC-14
- [ ] Propose by voice in Tamil, approve, reload and check the follow up → written in Tamil with ₹ digits; a card proposed in typed Hindi gets a Hindi follow up → AC-15
- [ ] Reopen an old conversation with cards in every state → each shows pending, Done, Rejected, Failed or Expired under its reply → AC-16
- [ ] Budgets & Goals page: create, change and delete a budget and a goal; add and withdraw money; a 21st goal returns 422; a budget at 80% shows "Near the limit", at 100% "Over budget"; each change adds an `agent_actions` row with `origin = 'manual'` → AC-17
- [ ] Signed out, open `/budgets` → redirected to sign in → AC-18

## Commands
- [ ] As user B: `curl -X POST -H "Authorization: Bearer <B token>" $API/api/actions/<A card id>/approve` (and `/reject`, `DELETE /api/budgets/<A id>`, `PATCH /api/goals/<A id>`, `POST /api/goals/<A id>/contributions`) → 404 each, nothing changes → AC-18
- [ ] Without a token, any `/api/actions`, `/api/budgets`, `/api/goals` route → 401 → AC-18
- [ ] `grep -n "execute" backend-node/src/utils/financeTools.js` → no tool calls an executor; propose tools only call `ctx.proposeAction` → AC-18
- [ ] In SQL, set a pending card's `decided_at` to 3 minutes ago → reopening the conversation shows Failed "Interrupted, nothing was confirmed. Ask again." → AC-11, AC-13
- [ ] `node src/scripts/checkEvidence.js --email <user>` (with a Food budget set) → all budget_status figures match their transactions → AC-8
- [ ] `node src/scripts/evalChat.js --email <user>` → the Actions table reports right cards (Q30 to Q34), false cards on read questions, and "did not change" for budgets, goals and contributions; rag mode proposes nothing → AC-9, AC-19
- [ ] `npm test` (backend) and `npm run lint` + `npm run build` (frontend) pass

## Value sourcing
- [ ] Valid categories: a category that only has credits (e.g. Salary) is refused for a budget; "food" matches "Food" → debit categories, case insensitive
- [ ] Spent this month: on the 1st of a month at 00:30 IST, a debit made at 23:30 IST on the last day of the previous month is not counted → IST month boundaries
- [ ] Overall spent equals all debits this month, including categories that have their own budget
- [ ] remaining is negative when over (page shows "₹X over"); pct is not rounded in the API (`/api/budgets`), only on screen
- [ ] State order: exactly 80% → near, exactly 100% → over, 79.9% → under
- [ ] Label and order: the overall budget shows as "Overall spending" and comes first; others by name
- [ ] Current amount: change the budget on the page after proposing, then approve → the change uses the card's amount and the card showed the old current amount
- [ ] Saved = sum of contributions including withdrawals
- [ ] months_left: deadline later this month → 1; deadline passed → 0
- [ ] needed_per_month: ₹50,000, ₹0 saved, 7 months → ₹7,143 (rounded up); null when reached or missed
- [ ] Goal state: saved ≥ target → reached even after the deadline; deadline before today (IST) with saved < target → missed
- [ ] goal_id resolved by name: "Am I on track for my BIKE goal" and "add ₹500 to bike" find "Bike"; an unknown name lists the user's goals
- [ ] Deadline: "by June" asked in July resolves to June next year; 10 years and one day ahead is refused
- [ ] Fraud card transaction_id: the id must be the user's open alert, checked at propose and again at approve
- [ ] Fraud card date shows the IST day of the transaction
- [ ] expires_at = created_at + 24 h (check the row)
- [ ] Follow up language: a typed English turn gets English; a voice `ta-IN` turn gets Tamil, also after the page reloads
- [ ] Follow up figures come from fresh `budget_status` / `goal_status`, not the card's preview (change spending between propose and approve)
- [ ] "Today" and "this month" are IST: around 23:00 to 01:00 IST the month and deadline checks follow India time, not UTC

## Acceptance-criteria coverage
- AC-1 UI 1 · AC-2 UI 2 · AC-3 UI 3 · AC-4 UI 4, 5, 6 · AC-5 UI 7 to 10 · AC-6 UI 11, 12, 22 · AC-7 UI 13, 14 · AC-8 UI 15, 16, Commands 5 · AC-9 UI 17, Commands 6 · AC-10 UI 18, 19 · AC-11 UI 20, Commands 4 · AC-12 UI 21 · AC-13 UI 22, 23, Commands 4 · AC-14 UI 24 · AC-15 UI 25 · AC-16 UI 2, 26 · AC-17 UI 6, 12, 27 · AC-18 UI 28, Commands 1 to 3 · AC-19 Commands 6
