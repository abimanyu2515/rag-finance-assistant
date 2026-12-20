import DashboardCard from './DashboardCard'
import { fmtCompact, totals } from '@/lib/dashboard'
import type { Transaction } from '@/types/transaction'

// Half-circle gauge in four quarters, filled from the left
const SEGMENTS = 4
const GAP = 2.5 // degrees between quarters
const RADIUS = 80
const point = (deg: number) => {
  const rad = (Math.PI * (180 - deg)) / 180
  return `${(100 + RADIUS * Math.cos(rad)).toFixed(2)} ${(100 - RADIUS * Math.sin(rad)).toFixed(2)}`
}
const arc = (from: number, to: number) => `M ${point(from)} A ${RADIUS} ${RADIUS} 0 0 1 ${point(to)}`

const Gauge = ({ pct }: { pct: number }) => (
  <svg viewBox='0 0 200 102' className='w-full max-w-64 mx-auto' aria-hidden='true'>
    <defs>
      <pattern id='gauge-hatch' width='5' height='5' patternUnits='userSpaceOnUse' patternTransform='rotate(45)'>
        <line x1='0' y1='0' x2='0' y2='5' stroke='var(--app-hatch)' strokeWidth='2' />
      </pattern>
    </defs>
    {Array.from({ length: SEGMENTS }, (_, i) => {
      const size = 180 / SEGMENTS
      const from = i * size + (i ? GAP / 2 : 0)
      const to = (i + 1) * size - (i < SEGMENTS - 1 ? GAP / 2 : 0)
      const share = Math.min(1, Math.max(0, (pct / 100) * SEGMENTS - i))
      const filled = arc(from, from + (to - from) * share)
      return (
        <g key={i} fill='none' strokeWidth='34'>
          <path d={arc(from, to)} stroke='var(--app-track)' />
          {share > 0 && <path d={filled} stroke='var(--app-brand)' />}
          {share > 0 && <path d={filled} stroke='url(#gauge-hatch)' />}
        </g>
      )
    })}
  </svg>
)

const FinancialHealthCard = ({ transactions, rangeLabel }: { transactions: Transaction[]; rangeLabel: string }) => {
  const { income, spending } = totals(transactions)
  const saved = income - spending
  const pct = income > 0 ? Math.max(0, (saved / income) * 100) : 0

  return (
    <DashboardCard title='Financial health' subtitle={rangeLabel}>
      <p className={`mt-4 text-2xl font-semibold tracking-tight ${saved < 0 ? 'text-neg' : ''}`}>
        {saved < 0 && '-'}{fmtCompact(Math.abs(saved))}
      </p>
      <p className='mt-1 text-xs text-ink-subtle'>{saved < 0 ? 'overspent, with' : 'saved of'} {fmtCompact(income)} income</p>

      <div className='relative my-auto pt-5'>
        <Gauge pct={pct} />
        <div className='absolute inset-x-0 bottom-0 text-center'>
          <p className='text-xl font-semibold'>{Math.round(pct)}%</p>
          <p className='text-[11px] text-ink-subtle'>of income saved</p>
        </div>
      </div>

      <p className='mt-5 text-xs text-ink-2'>
        {income <= 0
          ? 'No income recorded in this period.'
          : saved < 0
            ? `You spent ${fmtCompact(-saved)} more than you earned in this period.`
            : `You kept ${fmtCompact(saved)} after all expenses in this period.`}
      </p>
    </DashboardCard>
  )
}

export default FinancialHealthCard
