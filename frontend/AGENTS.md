# Frontend

## Overview

Next.js 16 App Router client for the finance app: sign in, dashboard, transactions list, fraud alerts, budgets and goals, and the AI assistant chat. Every data page is a client component that calls the Express backend directly with the NextAuth session's bearer token (see root `## Auth`).

## Key files

| File | Owns |
|---|---|
| `app/(auth)/` | Sign in and sign up pages (public routes) |
| `app/(root)/layout.tsx` | Signed in shell: `SidebarProvider` + `Sidebar` around every protected page |
| `components/PageShell.tsx` | Page frame (fixed header, sidebar offset). Wrap every `(root)` page in it; `fixed` fills the viewport (used by the chat), `hideTitle` keeps the title for screen readers (dashboard). The header search opens `/transactions?q=` |
| `components/Sidebar.tsx` | Nav items (defined inline here, not in `constants/`) |
| `lib/useTransactions.ts` | Shared hook: fetches `/api/transactions` (latest 100, newest first) with `refetch`; used by dashboard and transactions pages |
| `lib/dashboard.ts` | INR formatters (`fmt`, `fmtCompact`), date formatters, range filtering and previous-period totals (`applyRange`), `totals`, `spendByCategory` |
| `app/(root)/ai-assistant/page.tsx` | SSE chat consumer (event order contract in root `## Chat / RAG flow`); shows `{status}` tool labels in `TypingIndicator` until the first token |
| `components/assistant/ShowWork.tsx` | "Show your work" panel under assistant answers: lookups, date ranges, and transactions loaded on open (see root `## Chat / RAG flow`) |
| `app/(root)/fraud-detection/page.tsx` | Fraud alerts: review, undo, rescan. Data and actions in `lib/useFraudAlerts.ts`, one alert in `components/fraud/AlertCard.tsx` |
| `app/(root)/budgets/page.tsx` | Budgets & Goals: create, change, delete, add or withdraw goal money. Data and actions in `lib/useBudgets.ts` (also used by the dashboard), forms and cards in `components/budgets/`, types in `types/budget.ts` |
| `app/(root)/cash-flow/page.tsx` | Cash Flow: saved balance, recurring list (ignore and restore), month end forecast chart, purchase simulator (up to 3 unsaved scenarios). Data in `lib/useCashFlow.ts`, components in `components/cashflow/`, types in `types/cashflow.ts`; every figure comes from `/api/cashflow` (see [cashflow/AGENTS.md](../backend-node/src/services/cashflow/AGENTS.md)) |
| `components/dashboard/CashFlowCard.tsx` | Dashboard card: projected month end balance and range, sparkline, next recurring debits, or the "set your balance" and "not enough history" states |
| `components/assistant/ActionCard.tsx` | Approval card in the chat, one layout per action type; approve and reject handlers live in the ai-assistant page |
| `lib/sse.ts` | `readSSE`: parses the chat and approve streams |
| `components/transactions/AddDataMenu.tsx` | Demo data and Plaid Link actions |
| `lib/voice.ts`, `lib/useRecorder.ts` | Voice chat: language picker store, `/api/voice/*` calls, and the MediaRecorder hook (30 s cap) used by `ChatInput`; read-aloud playback lives in the ai-assistant page |
| `components/GoogleTranslate.tsx`, `components/LanguageSelect.tsx`, `lib/translate.ts` | Page translation (Google Translate website element, same six languages as voice). The script and Google's hidden combo are mounted once in `app/Provider.tsx`; `LanguageSelect` (app header and auth header) drives it. Google's top bar is hidden in `globals.css`. Also patches `Node.removeChild`/`insertBefore` so React survives Google's DOM rewrites |
| `app/globals.css` | Tailwind v4 `@theme` tokens and the light/dark palette |

## Conventions

- Import with the `@/` alias (maps to the `frontend/` root).
- shadcn/ui (`new-york`, zinc, lucide icons) lives in `components/ui/`; add primitives with `npx shadcn add <name>`, don't hand edit them. Feature components go in a folder per feature (`components/dashboard/`, `components/assistant/`, `components/transactions/`).
- Style with the app palette tokens (`bg-surface`, `bg-chrome`, `border-line`, `text-ink`, `text-ink-muted`, `bg-brand`, ...) instead of raw colors. They switch with the `.dark` class on `<html>` (toggled by `ThemeToggle`, no `next-themes`), so `dark:` variants are rarely needed. Primary buttons are `bg-action text-on-action` (black in light, white in dark). `bg-brand` (green) is for fills only, with `text-on-brand` on top; green text is `text-brand-ink`. Progress bars are a `bg-track` track with a `hatch` fill.
- Format money with `fmt` / `fmtCompact` from `lib/dashboard.ts` (INR, `en-IN` grouping).
- Pages must survive Google Translate (Indic text runs about twice as wide and taller): let text wrap rather than `whitespace-nowrap`, give flex/grid children `min-w-0` / `minmax(0,1fr)`, and use the `translated:` variant (in `globals.css`) for translation-only tweaks such as looser leading. Mark proper names (brand, user name, merchant names and their initials) `translate='no'` + `notranslate`.
- Toasts use `sonner` (`toast(...)`); the `Toaster` is mounted in `app/Provider.tsx`.
- Shared app types live in `types/` (`transaction.ts`, `chat.ts`, `fraud.ts`, `budget.ts`); `types/global.d.ts` declares a few ambient types (`NavItem`, `FormInputProps`).

## Gotchas

- A new protected page needs both a `PageShell` wrapper and an entry in the `proxy.ts` `matcher`, or it renders unprotected.
- Auth is NextAuth v4 (`next-auth` 4.x, `getToken` in `proxy.ts`), not Auth.js v5, so v5 docs and APIs don't apply.
- `constants/index.ts` `stats` holds hardcoded sample values, not live data.
- `next dev` writes the managed Next.js blocks at the end of this file. Leave them in place, and don't write their marker comments anywhere else: it looks for the first one.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
