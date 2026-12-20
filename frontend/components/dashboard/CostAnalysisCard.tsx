import DashboardCard from './DashboardCard'
import { fmt, fmtCompact, spendByCategory, totals } from '@/lib/dashboard'
import type { Transaction } from '@/types/transaction'

// CSS variables from globals.css. The order keeps neighbours apart for color-blind readers
// (orange beside green is not), so don't reorder.
const SLICE_COLORS = ['var(--app-peach)', 'var(--app-sun)', 'var(--app-brand)', 'var(--app-forest)']
const OTHER_COLOR = 'var(--app-ink-subtle)'

const CostAnalysisCard = ({ transactions, rangeLabel }: { transactions: Transaction[]; rangeLabel: string }) => {
  const total = totals(transactions).spending
  // Top 4 categories; the rest fold into "Other", so legend names stay unique
  const { sorted, storedOther } = spendByCategory(transactions)
  const rest = sorted.slice(4).reduce((s, [, v]) => s + v, 0) + storedOther
  const categories = [
    ...sorted.slice(0, 4).map(([name, value], i) => ({ name, value, color: SLICE_COLORS[i] })),
    ...(rest > 0 ? [{ name: 'Other', value: rest, color: OTHER_COLOR }] : []),
  ]

  return (
    <DashboardCard title='Cost analysis' subtitle={rangeLabel} action={{ label: 'View all', href: '/transactions' }}>
      <p className='mt-4 text-2xl font-semibold tracking-tight'>{fmtCompact(total)}</p>

      <div className='mt-3 flex h-6 gap-0.5' aria-hidden='true'>
        {categories.length === 0 && <span className='flex-1 rounded-sm bg-track' />}
        {categories.map(c => (
          <span
            key={c.name}
            className='hatch rounded-sm min-w-1'
            style={{ flexGrow: c.value, flexBasis: 0, backgroundColor: c.color }}
            title={`${c.name}: ${fmt(c.value)}`}
          />
        ))}
      </div>

      <ul className='mt-5 space-y-3 text-sm'>
        {categories.length === 0 && <li className='text-ink-subtle'>No spending in this period</li>}
        {categories.map(c => (
          <li key={c.name} className='flex items-center gap-2.5'>
            <span className='size-2.5 rounded-[2px] shrink-0' style={{ background: c.color }} />
            <span className='truncate flex-1'>{c.name}</span>
            <span className='text-xs text-ink-subtle tabular-nums'>{fmtCompact(c.value)}</span>
            <span className='w-9 text-right tabular-nums'>{Math.round((c.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </DashboardCard>
  )
}

export default CostAnalysisCard
