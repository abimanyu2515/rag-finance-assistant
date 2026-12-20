'use client'

import { useState } from 'react'
import { Field, FormButtons, FormError, errorText, inputClass, parseRupees } from './fields'

const OVERALL = '__overall__'

type Props = {
  /** Categories that can still get a budget; omitted when editing one */
  categories?: string[]
  /** Offer "Overall spending" (when there is no overall budget yet) */
  allowOverall?: boolean
  /** Editing: the budget's label and amount */
  editing?: { label: string; amount: number }
  onSubmit: (category: string | null, amount: number) => Promise<void>
  onCancel: () => void
}

const BudgetForm = ({ categories = [], allowOverall = false, editing, onSubmit, onCancel }: Props) => {
  const [category, setCategory] = useState(allowOverall ? OVERALL : categories[0] ?? '')
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = parseRupees(amount)
    if (!Number.isFinite(value) || value < 1) return setError('Enter an amount of at least ₹1.')
    setSaving(true)
    setError(null)
    try {
      await onSubmit(category === OVERALL ? null : category, value)
    } catch (err) {
      setError(errorText(err))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className='rounded-xl border border-line bg-surface p-4 space-y-4'>
      <div className='grid gap-4 sm:grid-cols-2'>
        {editing ? (
          <Field label='Budget'>{() => <p className='py-2 text-sm font-medium'>{editing.label}</p>}</Field>
        ) : (
          <Field label='Category' hint='One of your spending categories'>
            {(id) => (
              <select id={id} value={category} onChange={e => setCategory(e.target.value)} className={inputClass}>
                {allowOverall && <option value={OVERALL}>Overall spending (all categories)</option>}
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
          </Field>
        )}
        <Field label='Amount per month (₹)'>
          {(id) => (
            <input
              id={id}
              inputMode='decimal'
              autoFocus
              placeholder='5,000'
              value={amount}
              onChange={e => setAmount(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>
      </div>
      <FormError message={error} />
      <FormButtons saving={saving} submitLabel={editing ? 'Save' : 'Add budget'} onCancel={onCancel} />
    </form>
  )
}

export default BudgetForm
