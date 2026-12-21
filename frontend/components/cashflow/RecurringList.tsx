'use client'

import { useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, ChevronRight, EyeOff, Loader2, Repeat, RotateCcw } from 'lucide-react'
import { fmt } from '@/lib/dashboard'
import type { IgnoredSeries, RecurringSeries } from '@/types/cashflow'
import { fmtDay } from './shared'

type Props = {
  recurring: RecurringSeries[]
  ignored: IgnoredSeries[]
  onIgnore: (series: RecurringSeries) => Promise<void>
  onRestore: (item: IgnoredSeries) => Promise<void>
}

const iconButton =
  'shrink-0 flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-ink-muted hover:text-ink hover:bg-control-hover transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default'

const Row = ({ series, onIgnore }: { series: RecurringSeries; onIgnore: () => Promise<void> }) => {
  const [busy, setBusy] = useState(false)
  const credit = series.type === 'credit'
  const Icon = credit ? ArrowDownLeft : ArrowUpRight
  return (
    <li className='flex items-start gap-3 py-3'>
      <span className={`size-9 shrink-0 rounded-lg flex items-center justify-center ${credit ? 'bg-brand/15 text-brand-ink' : 'bg-control text-ink-muted'}`}>
        <Icon size={17} aria-label={credit ? 'Money in' : 'Money out'} />
      </span>
      <div className='flex-1 min-w-0'>
        <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
          <p className='font-medium truncate max-w-full' title={series.label}>{series.label}</p>
          <span className='rounded-full bg-control px-2 py-0.5 text-[11px] text-ink-muted'>
            {series.cadence === 'weekly' ? 'Weekly' : 'Monthly'}{series.kind === 'variable' && ', amount varies'}
          </span>
        </div>
        <p className='text-xs text-ink-subtle mt-0.5'>{series.reason}</p>
      </div>
      <div className='text-right shrink-0'>
        <p className={`font-semibold tabular-nums ${credit ? 'text-pos' : ''}`}>{credit ? '+' : '−'}{fmt(series.amount)}</p>
        <p className='text-xs mt-0.5'>
          {series.late && series.dueDate ? (
            <span className='text-peach-ink font-medium'>Late, was due {fmtDay(series.dueDate)}</span>
          ) : series.nextDate ? (
            <span className='text-ink-subtle'>Next {fmtDay(series.nextDate)}</span>
          ) : null}
        </p>
      </div>
      <button
        onClick={async () => {
          setBusy(true)
          try { await onIgnore() } finally { setBusy(false) }
        }}
        disabled={busy}
        className={iconButton}
        aria-label={`Ignore ${series.label}`}
        title='Not a regular payment? Ignore it'
      >
        {busy ? <Loader2 className='size-3.5 animate-spin' /> : <EyeOff className='size-3.5' />}
        <span className='max-sm:sr-only'>Ignore</span>
      </button>
    </li>
  )
}

const IgnoredRow = ({ item, onRestore }: { item: IgnoredSeries; onRestore: () => Promise<void> }) => {
  const [busy, setBusy] = useState(false)
  return (
    <li className='flex items-center gap-3 py-2'>
      <p className='flex-1 min-w-0 truncate text-sm text-ink-muted' title={item.label}>{item.label}</p>
      <button
        onClick={async () => {
          setBusy(true)
          try { await onRestore() } finally { setBusy(false) }
        }}
        disabled={busy}
        className={iconButton}
        aria-label={`Restore ${item.label}`}
      >
        {busy ? <Loader2 className='size-3.5 animate-spin' /> : <RotateCcw className='size-3.5' />} Restore
      </button>
    </li>
  )
}

/** Active regular payments with Ignore, and the ignored ones with Restore (AC-5). */
const RecurringList = ({ recurring, ignored, onIgnore, onRestore }: Props) => (
  <div>
    {recurring.length === 0 ? (
      <div className='py-8 flex flex-col items-center text-center'>
        <span className='size-12 rounded-full bg-control flex items-center justify-center text-ink-muted'><Repeat size={22} /></span>
        <p className='mt-3 font-medium'>No regular bills found yet</p>
        <p className='mt-1 text-sm text-ink-muted max-w-sm'>
          The forecast runs on your everyday spending alone. Bills show up here after they repeat 3 times, weekly or monthly.
        </p>
      </div>
    ) : (
      <ul className='divide-y divide-line-soft mt-2'>
        {recurring.map(s => <Row key={s.key} series={s} onIgnore={() => onIgnore(s)} />)}
      </ul>
    )}

    {ignored.length > 0 && (
      <details className='group mt-3 rounded-lg bg-control px-3 py-2'>
        <summary className='flex items-center gap-1.5 text-sm text-ink-muted cursor-pointer list-none select-none'>
          <ChevronRight size={15} className='transition-transform group-open:rotate-90' aria-hidden='true' />
          Ignored ({ignored.length})
          <span className='text-xs text-ink-subtle ml-1'>counted as everyday spending</span>
        </summary>
        <ul className='divide-y divide-line-soft mt-1'>
          {ignored.map(i => <IgnoredRow key={i.seriesKey} item={i} onRestore={() => onRestore(i)} />)}
        </ul>
      </details>
    )}
  </div>
)

export default RecurringList
