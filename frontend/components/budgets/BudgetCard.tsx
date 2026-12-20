'use client'

import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { fmt } from '@/lib/dashboard'
import type { Budget, BudgetState } from '@/types/budget'
import BudgetForm from './BudgetForm'
import { fillPct } from './fields'

const STATE: Record<BudgetState, { label: string; chip: string; bar: string }> = {
  under: { label: 'On track', chip: 'bg-pos/10 text-pos', bar: 'bg-brand' },
  near: { label: 'Near the limit', chip: 'bg-peach/20 text-peach-ink', bar: 'bg-peach' },
  over: { label: 'Over budget', chip: 'bg-neg/10 text-neg', bar: 'bg-neg' },
}

type Props = {
  budget: Budget
  onSave: (amount: number) => Promise<void>
  onDelete: () => void
}

const iconButton =
  'size-8 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-control-hover transition-colors cursor-pointer'

const BudgetCard = ({ budget, onSave, onDelete }: Props) => {
  const [editing, setEditing] = useState(false)
  const state = STATE[budget.state]
  const overall = budget.category == null

  if (editing) {
    return (
      <BudgetForm
        editing={{ label: budget.label, amount: budget.amount }}
        onSubmit={async (_category, amount) => {
          await onSave(amount)
          setEditing(false)
        }}
        onCancel={() => setEditing(false)}
      />
    )
  }

  return (
    <article className={`rounded-xl p-4 ${overall ? 'bg-brand/5 border border-brand/20' : 'bg-control'}`}>
      <div className='flex items-start gap-3'>
        <div className='flex-1 min-w-0'>
          <div className='flex flex-wrap items-center gap-2'>
            <h3 className='font-medium wrap-break-word'>{budget.label}</h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${state.chip}`}>{state.label}</span>
          </div>
          <p className='text-xs text-ink-muted mt-1'>
            {overall ? 'All your spending this month' : 'Per month'} · {fmt(budget.amount)}
          </p>
        </div>
        <div className='flex shrink-0 -mr-1'>
          <button onClick={() => setEditing(true)} className={iconButton} aria-label={`Change the ${budget.label} budget`} title='Change'>
            <Pencil className='size-4' />
          </button>
          <button onClick={onDelete} className={`${iconButton} hover:text-neg`} aria-label={`Delete the ${budget.label} budget`} title='Delete'>
            <Trash2 className='size-4' />
          </button>
        </div>
      </div>

      <div
        className='h-3 rounded-sm bg-track overflow-hidden mt-4'
        role='progressbar'
        aria-label={`${budget.label}: ${Math.round(budget.pct)}% of the budget spent`}
        aria-valuenow={Math.round(budget.pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`h-full rounded-sm hatch transition-all ${state.bar}`} style={{ width: `${fillPct(budget.spent, budget.amount)}%` }} />
      </div>

      <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mt-2 text-sm'>
        <p>
          <span className='font-medium'>{fmt(budget.spent)}</span>
          <span className='text-ink-muted'> spent · {Math.round(budget.pct)}%</span>
        </p>
        <p className={budget.remaining < 0 ? 'text-neg font-medium' : 'text-ink-muted'}>
          {budget.remaining < 0 ? `${fmt(-budget.remaining)} over` : `${fmt(budget.remaining)} left`}
        </p>
      </div>
    </article>
  )
}

export default BudgetCard
