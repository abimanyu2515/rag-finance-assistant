'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Field, FormError, inputClass } from '@/components/budgets/fields'
import { MAX_AMOUNT } from '@/types/cashflow'
import { errorText, hasAtMost2Decimals, parseRupees } from './shared'

type Props = {
  initial?: number
  submitLabel?: string
  onSubmit: (amount: number) => Promise<void>
  onCancel?: () => void
}

/** Your bank balance right now, in ₹ (AC-1). Negative is fine for an overdraft. */
const BalanceForm = ({ initial, submitLabel = 'Save balance', onSubmit, onCancel }: Props) => {
  const [text, setText] = useState(initial != null ? String(initial) : '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = parseRupees(text)
    if (!Number.isFinite(amount)) return setError('Type your balance as a number, like 45,000')
    if (!hasAtMost2Decimals(amount)) return setError('Use at most 2 decimals (paise)')
    if (Math.abs(amount) > MAX_AMOUNT) return setError('That is more than ₹1,00,00,000. Check the number')
    setError(null)
    setSaving(true)
    try {
      await onSubmit(amount)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className='flex flex-col gap-3' noValidate>
      <Field label='Bank balance right now (₹)' hint='Negative if you are overdrawn. We keep it current from your new transactions.'>
        {(id) => (
          <input
            id={id}
            inputMode='decimal'
            autoComplete='off'
            placeholder='e.g. 45,000'
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-invalid={error ? true : undefined}
            className={`${inputClass} text-base font-medium tabular-nums`}
            autoFocus={initial != null}
          />
        )}
      </Field>
      <FormError message={error} />
      <div className='flex gap-2 justify-end'>
        {onCancel && (
          <button
            type='button'
            onClick={onCancel}
            className='rounded-lg bg-control hover:bg-control-hover text-ink-2 px-4 py-2 text-sm transition-colors cursor-pointer'
          >
            Cancel
          </button>
        )}
        <button
          type='submit'
          disabled={saving}
          className='flex items-center gap-2 rounded-lg bg-action hover:bg-action-hover text-on-action px-4 py-2 text-sm transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default'
        >
          {saving && <Loader2 className='size-4 animate-spin' />}
          {submitLabel}
        </button>
      </div>
    </form>
  )
}

export default BalanceForm
