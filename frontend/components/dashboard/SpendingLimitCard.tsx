import Link from 'next/link'
import { Pencil } from 'lucide-react'
import { fillPct } from '@/components/budgets/fields'
import { fmtCompact } from '@/lib/dashboard'
import type { Budget, BudgetsResponse } from '@/types/budget'

const FILL: Record<Budget['state'], string> = { under: 'bg-brand', near: 'bg-peach', over: 'bg-neg' }

// The overall monthly budget, always for the current month whatever period the page shows
const SpendingLimitCard = ({ budgets, error }: { budgets: BudgetsResponse | null; error: string | null }) => {
  const overall = budgets?.budgets.find(b => b.category == null)

  return (
    <section className='bg-panel border border-line-soft rounded-xl p-4 sm:p-5 flex flex-col min-w-0'>
      <div className='flex items-start justify-between gap-3'>
        <div>
          <h2 className='text-lg font-semibold leading-tight translated:leading-snug'>Monthly spending limit</h2>
          <p className='text-xs text-ink-subtle mt-1'>
            {!overall ? 'All spending this month'
              : overall.remaining < 0 ? `${fmtCompact(-overall.remaining)} over this month`
              : `${fmtCompact(overall.remaining)} left this month`}
          </p>
        </div>
        <Link href='/budgets' aria-label='Change the spending limit' title='Change' className='size-8 shrink-0 flex items-center justify-center rounded-md hover:bg-control'>
          <Pencil size={16} />
        </Link>
      </div>

      {overall ? (
        <div className='mt-auto pt-4'>
          <div
            className='h-6 rounded-sm bg-track overflow-hidden'
            role='progressbar'
            aria-label='Share of the monthly limit spent'
            aria-valuenow={Math.round(overall.pct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className={`h-full rounded-sm hatch ${FILL[overall.state]}`} style={{ width: `${fillPct(overall.spent, overall.amount)}%` }} />
          </div>
          <div className='mt-1.5 flex justify-between text-xs'>
            <span className='font-medium'>{fmtCompact(overall.spent)}</span>
            <span className='text-ink-subtle'>{fmtCompact(overall.amount)}</span>
          </div>
        </div>
      ) : (
        <p className='mt-auto pt-4 text-sm text-ink-muted'>
          {budgets
            ? <>No overall limit yet. <Link href='/budgets' className='font-medium text-ink underline underline-offset-2'>Set one</Link></>
            : error ? 'Couldn’t load your budgets.' : 'Loading…'}
        </p>
      )}
    </section>
  )
}

export default SpendingLimitCard
