'use client'

import { useId } from 'react'
import { Loader2 } from 'lucide-react'

// Form pieces shared by the budget and goal forms

export const inputClass =
  'w-full bg-control border border-line rounded-lg px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-colors'

export const Field = ({ label, hint, children }: { label: string; hint?: string; children: (id: string) => React.ReactNode }) => {
  const id = useId()
  return (
    <div className='flex flex-col gap-1.5 min-w-0'>
      <label htmlFor={id} className='text-xs font-medium text-ink-muted'>{label}</label>
      {children(id)}
      {hint && <p className='text-[11px] text-ink-subtle'>{hint}</p>}
    </div>
  )
}

export const FormError = ({ message }: { message: string | null }) =>
  message ? <p role='alert' className='text-xs text-neg'>{message}</p> : null

type ButtonsProps = { saving: boolean; submitLabel: string; onCancel: () => void }

export const FormButtons = ({ saving, submitLabel, onCancel }: ButtonsProps) => (
  <div className='flex gap-2 justify-end'>
    <button
      type='button'
      onClick={onCancel}
      className='rounded-lg bg-control hover:bg-control-hover text-ink-2 px-4 py-2 text-sm transition-colors cursor-pointer'
    >
      Cancel
    </button>
    <button
      type='submit'
      disabled={saving}
      className='flex items-center gap-2 rounded-lg bg-action hover:bg-action-hover text-on-action px-4 py-2 text-sm transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default'
    >
      {saving && <Loader2 className='size-4 animate-spin' />}
      {submitLabel}
    </button>
  </div>
)

/** Rupees typed by a person: "5,000" or "₹5000.50" → 5000.5; NaN when not a number */
export const parseRupees = (text: string) => Number(text.replace(/[₹,\s]/g, ''))

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

// "2027-06-30": an India calendar day, as the backend stores deadlines
export const istDay = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

export const fmtDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** Bar fill for spent or saved against an amount, 0 to 100 */
export const fillPct = (value: number, max: number) => (max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0)
