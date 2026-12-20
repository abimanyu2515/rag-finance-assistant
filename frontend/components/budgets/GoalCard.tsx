'use client'

import { useState } from 'react'
import { Minus, Pencil, Plus, Trash2, Trophy } from 'lucide-react'
import { fmt } from '@/lib/dashboard'
import type { Goal } from '@/types/budget'
import type { GoalInput } from '@/lib/useBudgets'
import GoalForm from './GoalForm'
import { FormError, errorText, fillPct, fmtDay, inputClass, parseRupees } from './fields'

type Props = {
  goal: Goal
  onUpdate: (changes: GoalInput) => Promise<void>
  /** Negative withdraws */
  onAddMoney: (amount: number) => Promise<void>
  onDelete: () => void
}

const iconButton =
  'size-8 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-control-hover transition-colors cursor-pointer'
const moneyButton =
  'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default'

// Add or withdraw goal money, inline
const MoneyForm = ({ goal, onSubmit, onDone }: { goal: Goal; onSubmit: (amount: number) => Promise<void>; onDone: () => void }) => {
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async (sign: 1 | -1) => {
    const value = parseRupees(amount)
    if (!Number.isFinite(value) || value < 1) return setError('Enter an amount of at least ₹1.')
    setSaving(true)
    setError(null)
    try {
      await onSubmit(sign * value)
      onDone()
    } catch (e) {
      setError(errorText(e))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); send(1) }} className='mt-4 space-y-2'>
      <label className='sr-only' htmlFor={`money-${goal._id}`}>Amount for {goal.name} (₹)</label>
      <div className='flex flex-wrap gap-2'>
        <input
          id={`money-${goal._id}`}
          inputMode='decimal'
          autoFocus
          placeholder='Amount in ₹'
          value={amount}
          onChange={e => setAmount(e.target.value)}
          className={`${inputClass} flex-1 min-w-32 bg-panel`}
        />
        <button type='submit' disabled={saving} className={`${moneyButton} bg-pos/10 hover:bg-pos/20 text-pos`}>
          <Plus className='size-4' /> Add
        </button>
        <button type='button' onClick={() => send(-1)} disabled={saving || goal.saved <= 0} className={`${moneyButton} bg-panel border border-line hover:bg-control-hover text-ink-2`}>
          <Minus className='size-4' /> Withdraw
        </button>
        <button type='button' onClick={onDone} className={`${moneyButton} text-ink-muted hover:text-ink`}>Cancel</button>
      </div>
      <FormError message={error} />
    </form>
  )
}

const GoalCard = ({ goal, onUpdate, onAddMoney, onDelete }: Props) => {
  const [mode, setMode] = useState<'view' | 'edit' | 'money'>('view')
  const pct = fillPct(goal.saved, goal.targetAmount)

  if (mode === 'edit') {
    return (
      <GoalForm
        goal={goal}
        onSubmit={async ({ name, targetAmount, deadline }) => {
          // Only what changed: the backend refuses an edit that changes nothing
          const changes: GoalInput = {}
          if (name !== goal.name) changes.name = name
          if (targetAmount !== goal.targetAmount) changes.targetAmount = targetAmount
          if (deadline !== goal.deadline) changes.deadline = deadline
          if (Object.keys(changes).length) await onUpdate(changes)
          setMode('view')
        }}
        onCancel={() => setMode('view')}
      />
    )
  }

  return (
    <article className='rounded-xl bg-control p-4'>
      <div className='flex items-start gap-3'>
        <div className='flex-1 min-w-0'>
          <div className='flex flex-wrap items-center gap-2'>
            <h3 className='font-medium wrap-break-word'>{goal.name}</h3>
            {goal.state === 'reached' && (
              <span className='flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium bg-pos/10 text-pos'>
                <Trophy className='size-3' aria-hidden='true' /> Reached
              </span>
            )}
            {goal.state === 'missed' && (
              <span className='rounded-full px-2 py-0.5 text-[11px] font-medium bg-neg/10 text-neg'>Missed</span>
            )}
          </div>
          <p className='text-xs text-ink-muted mt-1'>
            By {fmtDay(goal.deadline)}
            {goal.state === 'active' && ` · ${goal.monthsLeft} month${goal.monthsLeft === 1 ? '' : 's'} left`}
          </p>
        </div>
        <div className='flex shrink-0 -mr-1'>
          <button onClick={() => setMode('edit')} className={iconButton} aria-label={`Change the ${goal.name} goal`} title='Change'>
            <Pencil className='size-4' />
          </button>
          <button onClick={onDelete} className={`${iconButton} hover:text-neg`} aria-label={`Delete the ${goal.name} goal`} title='Delete'>
            <Trash2 className='size-4' />
          </button>
        </div>
      </div>

      <div
        className='h-3 rounded-sm bg-track overflow-hidden mt-4'
        role='progressbar'
        aria-label={`${goal.name}: ${Math.round(pct)}% saved`}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`h-full rounded-sm hatch transition-all ${goal.state === 'reached' ? 'bg-pos' : goal.state === 'missed' ? 'bg-neg' : 'bg-brand'}`} style={{ width: `${pct}%` }} />
      </div>

      <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mt-2 text-sm'>
        <p>
          <span className='font-medium'>{fmt(goal.saved)}</span>
          <span className='text-ink-muted'> of {fmt(goal.targetAmount)}</span>
        </p>
        {goal.neededPerMonth != null ? (
          <p className='text-ink-muted'><span className='text-ink font-medium'>{fmt(goal.neededPerMonth)}</span> a month to get there</p>
        ) : goal.state === 'missed' ? (
          <p className='text-ink-muted'>{fmt(goal.remaining)} short</p>
        ) : null}
      </div>

      {mode === 'money' ? (
        <MoneyForm goal={goal} onSubmit={onAddMoney} onDone={() => setMode('view')} />
      ) : (
        <button
          onClick={() => setMode('money')}
          className='mt-4 flex items-center gap-1.5 rounded-lg bg-panel border border-line hover:bg-control-hover text-ink-2 px-3 py-2 text-sm transition-colors cursor-pointer'
        >
          <Plus className='size-4' /> Add or withdraw money
        </button>
      )}
    </article>
  )
}

export default GoalCard
