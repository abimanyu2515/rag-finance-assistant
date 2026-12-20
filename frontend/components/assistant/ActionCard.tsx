'use client'

import { Ban, Check, CircleAlert, Clock, Loader2, PiggyBank, ShieldAlert, Target, Wallet, X } from 'lucide-react'
import { fmt } from '@/lib/dashboard'
import type { ActionStatus, AgentAction, GoalChange } from '@/types/chat'

// Plain India calendar days ("2027-06-30"): format in UTC so the browser's zone can't shift them
const fmtDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const fmtMonth = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })

const TITLES: Record<AgentAction['type'], string> = {
  budget_set: 'Set a monthly budget',
  budget_delete: 'Remove a budget',
  goal_create: 'New savings goal',
  goal_update: 'Change a goal',
  goal_delete: 'Delete a goal',
  goal_contribute: 'Goal money',
  fraud_review: 'Fraud review',
}

const ICONS: Record<AgentAction['type'], typeof Wallet> = {
  budget_set: Wallet,
  budget_delete: Wallet,
  goal_create: Target,
  goal_update: Target,
  goal_delete: Target,
  goal_contribute: PiggyBank,
  fraud_review: ShieldAlert,
}

const STATUS: Record<ActionStatus, { label: string; className: string }> = {
  pending: { label: 'Waiting for you', className: 'bg-brand/10 text-brand-ink' },
  executed: { label: 'Done', className: 'bg-pos/10 text-pos' },
  failed: { label: 'Failed', className: 'bg-neg/10 text-neg' },
  rejected: { label: 'Rejected', className: 'bg-control text-ink-muted' },
  expired: { label: 'Expired', className: 'bg-control text-ink-muted' },
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className='flex items-baseline justify-between gap-4 py-1'>
    <dt className='text-ink-muted shrink-0'>{label}</dt>
    <dd className='text-right text-ink font-medium min-w-0 wrap-break-word'>{children}</dd>
  </div>
)

const Bar = ({ value, max, tone = 'brand' }: { value: number; max: number; tone?: 'brand' | 'neg' | 'pos' }) => {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const color = tone === 'neg' ? 'bg-neg' : tone === 'pos' ? 'bg-pos' : 'bg-brand'
  return (
    <div className='h-1.5 rounded-sm bg-track overflow-hidden mt-1.5' aria-hidden='true'>
      <div className={`h-full rounded-sm hatch ${color}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

const changeValue = (c: GoalChange, v: string | number) =>
  c.field === 'target_amount' ? fmt(Number(v)) : c.field === 'deadline' ? fmtDay(String(v)) : String(v)

const CHANGE_LABEL: Record<GoalChange['field'], string> = { name: 'Name', target_amount: 'Target', deadline: 'Deadline' }

// What the change does, from the server built preview
const Details = ({ action }: { action: AgentAction }) => {
  switch (action.type) {
    case 'budget_set': {
      const p = action.preview
      const over = p.spent > p.amount
      return (
        <>
          <Row label='Budget'>{p.label}</Row>
          <Row label='Per month'>
            {p.current != null
              ? <><span className='text-ink-muted line-through font-normal mr-1.5'>{fmt(p.current)}</span>{fmt(p.amount)}</>
              : <>{fmt(p.amount)} <span className='text-ink-muted font-normal'>(new)</span></>}
          </Row>
          <div className='py-1'>
            <div className='flex items-baseline justify-between gap-4'>
              <span className='text-ink-muted'>Spent in {fmtMonth(p.month)}</span>
              <span className={`font-medium ${over ? 'text-neg' : 'text-ink'}`}>{fmt(p.spent)}</span>
            </div>
            <Bar value={p.spent} max={p.amount} tone={over ? 'neg' : 'brand'} />
          </div>
        </>
      )
    }
    case 'budget_delete':
      return (
        <>
          <Row label='Budget'>{action.preview.label}</Row>
          <Row label='Per month'>{fmt(action.preview.amount)}</Row>
        </>
      )
    case 'goal_create': {
      const p = action.preview
      return (
        <>
          <Row label='Goal'>{p.name}</Row>
          <Row label='Target'>{fmt(p.targetAmount)}</Row>
          <Row label='Deadline'>{fmtDay(p.deadline)}</Row>
          {p.neededPerMonth != null && (
            <Row label='Needed per month'>
              {fmt(p.neededPerMonth)} <span className='text-ink-muted font-normal'>for {p.monthsLeft} month{p.monthsLeft === 1 ? '' : 's'}</span>
            </Row>
          )}
        </>
      )
    }
    case 'goal_update':
      return (
        <>
          <Row label='Goal'>{action.preview.name}</Row>
          {action.preview.changes.map(c => (
            <Row key={c.field} label={CHANGE_LABEL[c.field]}>
              <span className='text-ink-muted line-through font-normal mr-1.5'>{changeValue(c, c.before)}</span>
              {changeValue(c, c.after)}
            </Row>
          ))}
        </>
      )
    case 'goal_delete': {
      const p = action.preview
      return (
        <>
          <Row label='Goal'>{p.name}</Row>
          <Row label='Saved'>{fmt(p.saved)} of {fmt(p.targetAmount)}</Row>
          <p className='pt-1 text-ink-muted'>Its record of money added and withdrawn is deleted with it.</p>
        </>
      )
    }
    case 'goal_contribute': {
      const p = action.preview
      return (
        <>
          <Row label='Goal'>{p.name}</Row>
          <Row label={p.amount >= 0 ? 'Add' : 'Withdraw'}>
            <span className={p.amount >= 0 ? 'text-pos' : 'text-neg'}>{p.amount >= 0 ? '+' : '−'}{fmt(Math.abs(p.amount))}</span>
          </Row>
          <div className='py-1'>
            <div className='flex items-baseline justify-between gap-4'>
              <span className='text-ink-muted'>Saved</span>
              <span className='font-medium text-ink'>
                <span className='text-ink-muted font-normal'>{fmt(p.savedBefore)} → </span>{fmt(p.savedAfter)}
                <span className='text-ink-muted font-normal'> of {fmt(p.targetAmount)}</span>
              </span>
            </div>
            <Bar value={p.savedAfter} max={p.targetAmount} tone={p.savedAfter >= p.targetAmount ? 'pos' : 'brand'} />
          </div>
        </>
      )
    }
    case 'fraud_review': {
      const p = action.preview
      return (
        <>
          <Row label='Payment'>{p.merchant} · {fmtDay(p.date)}</Row>
          <Row label='Amount'><span className='text-neg'>−{fmt(p.amount)}</span></Row>
          <Row label='Mark it as'>{p.review === 'confirmed' ? 'Fraud' : 'Fine, it was me'}</Row>
          {p.reasons.length > 0 && (
            <ul className='mt-1 space-y-0.5 text-ink-muted list-disc pl-4'>
              {p.reasons.map(r => <li key={r} className='first-letter:uppercase'>{r}</li>)}
            </ul>
          )}
        </>
      )
    }
  }
}

type Props = {
  action: AgentAction
  /** A request for this card is running */
  busy?: boolean
  /** The reply is still streaming: decisions wait until it is saved */
  disabled?: boolean
  onApprove?: (action: AgentAction) => void
  onReject?: (action: AgentAction) => void
}

const buttonClass =
  'flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default'

// One change the assistant proposed. Nothing happens until Approve is pressed.
const ActionCard = ({ action, busy = false, disabled = false, onApprove, onReject }: Props) => {
  const Icon = ICONS[action.type]
  const status = STATUS[action.status]
  const pending = action.status === 'pending'
  const reason = action.result?.reason
  const confirmFraud = action.type === 'fraud_review' && action.preview.review === 'confirmed'

  return (
    <article
      className={`w-full rounded-xl border bg-panel text-xs sm:text-sm transition-opacity ${
        pending ? 'border-brand/40 shadow-sm' : 'border-line-soft'
      } ${action.status === 'rejected' || action.status === 'expired' ? 'opacity-75' : ''}`}
      aria-label={`${TITLES[action.type]}: ${status.label}`}
    >
      <header className='flex items-center gap-2.5 px-4 pt-3 pb-2'>
        <span className='size-7 shrink-0 rounded-lg bg-control flex items-center justify-center text-brand-ink'>
          <Icon className='size-4' aria-hidden='true' />
        </span>
        <h3 className='font-medium text-ink flex-1 min-w-0'>{TITLES[action.type]}</h3>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${status.className}`}>{status.label}</span>
      </header>

      <dl className='px-4 pb-3'>
        <Details action={action} />
      </dl>

      <footer className='border-t border-line-soft px-4 py-3'>
        {pending ? (
          <div className='flex flex-wrap items-center gap-2'>
            <button
              onClick={() => onApprove?.(action)}
              disabled={busy || disabled || !onApprove}
              className={`${buttonClass} ${confirmFraud ? 'bg-neg hover:opacity-90 text-white dark:text-black' : 'bg-action hover:bg-action-hover text-on-action'}`}
            >
              {busy ? <Loader2 className='size-4 animate-spin' /> : confirmFraud ? <Ban className='size-4' /> : <Check className='size-4' />}
              Approve
            </button>
            <button
              onClick={() => onReject?.(action)}
              disabled={busy || disabled || !onReject}
              className={`${buttonClass} bg-control hover:bg-control-hover text-ink-2`}
            >
              <X className='size-4' /> Reject
            </button>
            <p className='w-full sm:w-auto sm:ml-auto text-[11px] text-ink-subtle'>
              {disabled ? 'You can decide once the reply has finished.' : 'Nothing changes until you approve.'}
            </p>
          </div>
        ) : action.status === 'executed' ? (
          <p className='flex items-start gap-1.5 text-pos'>
            <Check className='size-4 shrink-0 mt-px' aria-hidden='true' />
            <span>{action.result?.outcome ?? 'Done.'}</span>
          </p>
        ) : action.status === 'failed' ? (
          <p className='flex items-start gap-1.5 text-neg'>
            <CircleAlert className='size-4 shrink-0 mt-px' aria-hidden='true' />
            <span>{reason ?? 'This change failed. Nothing was confirmed.'}</span>
          </p>
        ) : action.status === 'rejected' ? (
          <p className='flex items-center gap-1.5 text-ink-muted'>
            <X className='size-4 shrink-0' aria-hidden='true' /> You rejected this. Nothing changed.
          </p>
        ) : (
          <p className='flex items-start gap-1.5 text-ink-muted'>
            <Clock className='size-4 shrink-0 mt-px' aria-hidden='true' />
            <span>{reason ?? 'Expired without a decision.'} Nothing changed.</span>
          </p>
        )}
      </footer>
    </article>
  )
}

export default ActionCard
