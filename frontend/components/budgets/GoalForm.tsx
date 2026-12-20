'use client'

import { useState } from 'react'
import type { Goal } from '@/types/budget'
import type { GoalInput } from '@/lib/useBudgets'
import { Field, FormButtons, FormError, errorText, inputClass, istDay, parseRupees } from './fields'

// The earliest deadline the backend accepts: tomorrow, India time
const tomorrowIST = () => istDay(new Date(Date.now() + 86_400_000))

type Props = {
  /** Editing an existing goal; only the changed fields are sent */
  goal?: Goal
  onSubmit: (values: Required<GoalInput>) => Promise<void>
  onCancel: () => void
}

const GoalForm = ({ goal, onSubmit, onCancel }: Props) => {
  const [minDeadline] = useState(tomorrowIST)
  const [name, setName] = useState(goal?.name ?? '')
  const [target, setTarget] = useState(goal ? String(goal.targetAmount) : '')
  const [deadline, setDeadline] = useState(goal?.deadline ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const targetAmount = parseRupees(target)
    if (!name.trim()) return setError('Give the goal a name.')
    if (!Number.isFinite(targetAmount) || targetAmount < 1) return setError('Enter a target of at least ₹1.')
    if (!deadline) return setError('Pick a deadline.')
    setSaving(true)
    setError(null)
    try {
      await onSubmit({ name: name.trim(), targetAmount, deadline })
    } catch (err) {
      setError(errorText(err))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className='rounded-xl border border-line bg-surface p-4 space-y-4'>
      <div className='grid gap-4 sm:grid-cols-3'>
        <Field label='Name'>
          {(id) => (
            <input id={id} autoFocus maxLength={60} placeholder='Bike' value={name} onChange={e => setName(e.target.value)} className={inputClass} />
          )}
        </Field>
        <Field label='Target (₹)'>
          {(id) => (
            <input id={id} inputMode='decimal' placeholder='50,000' value={target} onChange={e => setTarget(e.target.value)} className={inputClass} />
          )}
        </Field>
        <Field label='Deadline'>
          {(id) => (
            <input id={id} type='date' min={goal ? undefined : minDeadline} value={deadline} onChange={e => setDeadline(e.target.value)} className={inputClass} />
          )}
        </Field>
      </div>
      <FormError message={error} />
      <FormButtons saving={saving} submitLabel={goal ? 'Save' : 'Create goal'} onCancel={onCancel} />
    </form>
  )
}

export default GoalForm
