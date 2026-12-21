import { CircleAlert, CircleCheck, CircleX } from 'lucide-react'
import type { Verdict } from '@/types/cashflow'

// Pieces shared by the Cash Flow page, its components and the dashboard card

export const VERDICT: Record<Verdict, { label: string; chip: string; icon: typeof CircleCheck; text: string }> = {
  green: { label: 'Comfortable', chip: 'bg-brand text-on-brand', icon: CircleCheck, text: 'stays above your safety buffer' },
  amber: { label: 'Tight', chip: 'bg-peach/20 text-peach-ink', icon: CircleAlert, text: 'dips below your safety buffer but stays above ₹0' },
  red: { label: 'Short', chip: 'bg-neg/10 text-neg', icon: CircleX, text: 'goes below ₹0' },
}

export const VerdictChip = ({ verdict, className = '' }: { verdict: Verdict; className?: string }) => {
  const v = VERDICT[verdict]
  const Icon = v.icon
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${v.chip} ${className}`}>
      <Icon size={13} aria-hidden='true' /> {v.label}
    </span>
  )
}

// CSS variables, so chart lines follow the light/dark theme
export const ACTUAL_COLOR = 'var(--app-ink)'
export const FORECAST_COLOR = 'var(--app-brand)'
export const BUFFER_COLOR = 'var(--app-peach)'
export const SCENARIO_COLORS = ['var(--app-scenario-1)', 'var(--app-scenario-2)', 'var(--app-scenario-3)']

/** "21 Dec" for an India calendar day "2026-12-21" */
export const fmtDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** "21 Dec 2026" */
export const fmtDayYear = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** "Jan 27" for "2027-01" */
export const fmtMonth = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })

/** "21 Dec, 3:40 pm" in India time, for the moment a balance was saved */
export const fmtMoment = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

/** A signed rupee amount: "−₹1,200" */
export const fmtSigned = (n: number, format: (n: number) => string) => `${n < 0 ? '−' : ''}${format(Math.abs(n))}`

/** Rupees typed by a person: "5,000", "₹5000.50" or "-1200" → number; NaN when not a number */
export const parseRupees = (text: string) => {
  const clean = text.replace(/[₹,\s]/g, '').replace(/^−/, '-')
  return clean === '' ? NaN : Number(clean)
}

export const hasAtMost2Decimals = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
