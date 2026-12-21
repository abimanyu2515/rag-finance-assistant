'use client'

import { X } from 'lucide-react'
import { fmt, fmtCompact } from '@/lib/dashboard'
import { EMI_INCOME_WARN, type Scenario, type Verdict } from '@/types/cashflow'
import { VERDICT, VerdictChip, fmtDayYear, fmtSigned } from './shared'

type Props = {
  scenario: Scenario
  color: string
  baseline: Verdict
  monthlyIncome: number | null
  buffer: number
  onRemove: () => void
}

const Figure = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className='min-w-0'>
    <dt className='text-[11px] text-ink-subtle'>{label}</dt>
    <dd className={`tabular-nums truncate ${strong ? 'text-lg font-semibold' : 'text-sm font-medium'}`}>{value}</dd>
  </div>
)

/** One "what if" result: cost, verdict, lowest point, EMI against income (AC-11 to AC-13). */
const ScenarioCard = ({ scenario, color, baseline, monthlyIncome, buffer, onRemove }: Props) => {
  const r = scenario.result
  const emi = r.mode === 'emi'
  const title = r.label ?? (emi ? `${fmtCompact(r.price)} on ${r.tenureMonths} month EMI` : `${fmtCompact(r.price)} paid at once`)
  const highShare = r.emiToIncome != null && r.emiToIncome >= EMI_INCOME_WARN

  return (
    <article className='rounded-xl border border-line-soft bg-control p-4 flex flex-col gap-3 min-w-0' style={{ borderTop: `3px solid ${color}` }}>
      <div className='flex items-start gap-2'>
        <div className='flex-1 min-w-0'>
          <h3 className='font-medium truncate' title={title}>{title}</h3>
          {r.label && (
            <p className='text-xs text-ink-subtle'>
              {fmt(r.price)} {emi ? `· ${r.tenureMonths} months at ${r.annualRate}%` : '· paid at once'}
            </p>
          )}
          {!r.label && emi && <p className='text-xs text-ink-subtle'>at {r.annualRate}% a year{r.annualRate === 0 && ', no cost EMI'}</p>}
        </div>
        <VerdictChip verdict={r.verdict} />
        <button
          onClick={onRemove}
          className='-mr-1 -mt-1 size-7 shrink-0 flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-control-hover cursor-pointer'
          aria-label={`Remove ${title}`}
        >
          <X size={15} />
        </button>
      </div>

      <dl className='grid grid-cols-2 gap-x-4 gap-y-2'>
        {emi ? (
          <>
            <Figure label='Monthly instalment' value={fmt(r.emi ?? 0)} strong />
            <Figure label='Total cost' value={fmt(r.totalCost)} strong />
            <Figure label='Total interest' value={fmt(r.totalInterest ?? 0)} />
            <Figure label='Paid today' value={fmt((r.downPayment ?? 0) + (r.processingFee ?? 0))} />
          </>
        ) : (
          <Figure label='Total cost' value={fmt(r.totalCost)} strong />
        )}
      </dl>

      <p className='text-sm text-ink-2'>
        Your balance {VERDICT[r.verdict].text}. Lowest point{' '}
        <span className={`font-semibold tabular-nums ${r.lowest.balance < 0 ? 'text-neg' : ''}`}>{fmtSigned(r.lowest.balance, fmtCompact)}</span>{' '}
        on {fmtDayYear(r.lowest.date)}
        {buffer > 0 && <span className='text-ink-subtle'> (buffer {fmtCompact(buffer)})</span>}.
      </p>
      <p className='text-xs text-ink-muted'>
        In a bad month: <span className='font-medium tabular-nums'>{fmtSigned(r.lowest.lowBand, fmtCompact)}</span>
      </p>

      {emi && (
        <p className={`text-xs rounded-lg px-2.5 py-1.5 ${highShare ? 'bg-peach/20 text-peach-ink font-medium' : 'bg-panel text-ink-muted'}`}>
          {r.emiToIncome != null
            ? `The instalment is ${r.emiToIncome}% of your regular monthly income${monthlyIncome ? ` (${fmtCompact(monthlyIncome)})` : ''}${highShare ? ', a heavy share' : ''}.`
            : 'No regular income detected, so the instalment can’t be compared to it.'}
        </p>
      )}

      {baseline !== 'green' && (
        <p className='text-xs text-peach-ink'>
          {baseline === 'red' ? 'Already short' : 'Already tight'} before this purchase.
        </p>
      )}
    </article>
  )
}

export default ScenarioCard
