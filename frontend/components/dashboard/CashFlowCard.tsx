'use client'

import Link from 'next/link'
import { ArrowRight, History, Wallet } from 'lucide-react'
import { Area, ComposedChart, Line, ResponsiveContainer } from 'recharts'
import DashboardCard from '@/components/dashboard/DashboardCard'
import { ACTUAL_COLOR, FORECAST_COLOR, VerdictChip, fmtDay, fmtSigned } from '@/components/cashflow/shared'
import { fmt, fmtCompact } from '@/lib/dashboard'
import { useCashFlow } from '@/lib/useCashFlow'

const Blocked = ({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) => (
  <Link href='/cash-flow' className='mt-4 flex items-center gap-3 rounded-xl bg-control hover:bg-control-hover p-3 transition-colors'>
    <span className='size-10 shrink-0 rounded-lg bg-panel flex items-center justify-center text-ink-muted'>{icon}</span>
    <span className='flex-1 min-w-0'>
      <span className='block text-sm font-medium'>{title}</span>
      <span className='block text-xs text-ink-subtle'>{text}</span>
    </span>
    <ArrowRight size={16} className='text-ink-muted' aria-hidden='true' />
  </Link>
)

/** Month end forecast, sparkline and the next 2 bills, linking to the Cash Flow page (AC-14). */
const CashFlowCard = ({ className = '' }: { className?: string }) => {
  const { forecast, error } = useCashFlow()

  let body: React.ReactNode
  if (error && !forecast) {
    body = <p className='mt-4 text-sm text-neg'>Couldn’t load the forecast</p>
  } else if (!forecast) {
    body = <div className='mt-4 h-32 rounded-xl bg-control animate-pulse' aria-busy='true' aria-label='Loading forecast' />
  } else if (forecast.status === 'no_balance') {
    body = <Blocked icon={<Wallet size={18} />} title='Set your balance' text='Enter it once to see where your money is heading' />
  } else if (forecast.status === 'not_enough_history') {
    body = <Blocked icon={<History size={18} />} title='Need about 2 months of transactions' text='Load demo data or connect a bank to forecast' />
  } else {
    const { monthEnd } = forecast
    const data = forecast.daily.map(d => ({ actual: d.actual, expected: d.expected, band: d.low != null ? [d.low, d.high] : undefined }))
    const bills = forecast.upcoming.filter(u => u.type === 'debit').slice(0, 2)
    body = (
      <>
        <div className='mt-4 flex items-end justify-between gap-3'>
          <div className='min-w-0'>
            <p className={`text-2xl font-semibold tracking-tight tabular-nums ${monthEnd.expected < 0 ? 'text-neg' : ''}`}>{fmtSigned(monthEnd.expected, fmtCompact)}</p>
            <p className='text-xs text-ink-subtle mt-0.5'>
              {monthEnd.low !== monthEnd.high
                ? `${fmtSigned(monthEnd.low, fmtCompact)} to ${fmtSigned(monthEnd.high, fmtCompact)} likely`
                : 'Today is the month end'}
            </p>
          </div>
          <VerdictChip verdict={forecast.verdict} />
        </div>
        <div className='h-16 mt-3' aria-hidden='true'>
          <ResponsiveContainer width='100%' height='100%'>
            <ComposedChart data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
              <Area dataKey='band' stroke='none' fill={FORECAST_COLOR} fillOpacity={0.18} isAnimationActive={false} />
              <Line dataKey='expected' stroke={FORECAST_COLOR} strokeWidth={2} strokeDasharray='4 3' dot={false} isAnimationActive={false} />
              <Line dataKey='actual' stroke={ACTUAL_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className='mt-3'>
          <p className='text-xs font-medium text-ink-muted'>Next bills</p>
          {bills.length === 0 ? (
            <p className='text-xs text-ink-subtle mt-1'>No regular bills found yet</p>
          ) : (
            <ul className='mt-1 space-y-1'>
              {bills.map(b => (
                <li key={`${b.key}-${b.date}`} className='flex items-center gap-2 text-sm'>
                  <span className='truncate flex-1 min-w-0' title={b.label}>{b.label}</span>
                  <span className={`text-xs shrink-0 ${b.late ? 'text-peach-ink' : 'text-ink-subtle'}`}>{b.late ? 'late' : fmtDay(b.date)}</span>
                  <span className='tabular-nums font-medium shrink-0'>{fmt(b.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </>
    )
  }

  return (
    <DashboardCard
      title='Cash flow'
      subtitle={forecast?.status === 'ok' ? `Expected on ${fmtDay(forecast.monthEnd.date)}` : 'Month end forecast'}
      action={{ label: 'Open', href: '/cash-flow' }}
      className={className}
    >
      {body}
    </DashboardCard>
  )
}

export default CashFlowCard
