'use client'

import { useState } from 'react'
import { ChartColumn, ChartLine, TrendingDown, TrendingUp } from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type BarShapeProps,
} from 'recharts'
import { dayStart, fmt, fmtAxis, fmtCompact, fmtDayMonth, totals } from '@/lib/dashboard'
import type { Transaction } from '@/types/transaction'

// CSS variables from globals.css, so the chart follows the light/dark theme
const SAVED_COLOR = 'var(--app-sun)'
const INCOME_COLOR = 'var(--app-brand)'
const EXPENSES_COLOR = 'var(--app-peach)'

const LEGEND = [
  { label: 'Saved from income', color: SAVED_COLOR, barsOnly: true },
  { label: 'Income', color: INCOME_COLOR },
  { label: 'Expenses', color: EXPENSES_COLOR },
]

type Bucket = {
  label: string
  income: number
  expenses: number
  saved: number
  // Bar heights: income splits into the part spent and the part saved; expenses go below the axis
  incomeSpent: number
  expensesDown: number
}

type Props = {
  transactions: Transaction[]
  byDay: boolean
  // Totals of the equal-length period before this one; null when not comparable
  previous: { income: number; spending: number } | null
  days: number
  loading: boolean
  rangeControl: React.ReactNode
}

// Income and expenses per day or month, oldest first, with empty periods kept as gaps
const toBuckets = (transactions: Transaction[], byDay: boolean): Bucket[] => {
  if (!transactions.length) return []
  const startOf = (d: Date) => (byDay ? dayStart(d) : new Date(d.getFullYear(), d.getMonth(), 1))
  const groups = new Map<number, Transaction[]>()
  for (const tx of transactions) {
    const key = startOf(new Date(tx.timestamp)).getTime()
    groups.set(key, [...(groups.get(key) ?? []), tx])
  }
  const keys = [...groups.keys()]
  const last = Math.max(...keys)
  const buckets: Bucket[] = []
  let cursor = new Date(Math.min(...keys))
  while (cursor.getTime() <= last) {
    const { income, spending } = totals(groups.get(cursor.getTime()) ?? [])
    const saved = Math.max(0, income - spending)
    buckets.push({
      label: byDay ? fmtDayMonth(cursor) : cursor.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }),
      income,
      expenses: spending,
      saved,
      incomeSpent: income - saved,
      expensesDown: -spending,
    })
    cursor = byDay
      ? new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1)
      : new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
  }
  return buckets
}

// Only the active period is colored; the others stay gray until hovered
const segment = (color: string, activeIndex: number) => {
  const Segment = ({ x, y, width, height, index }: BarShapeProps) => {
    const h = Math.abs(Number(height)) - 2
    if (!(h > 0)) return null
    const box = { x: Number(x), y: Math.min(Number(y), Number(y) + Number(height)) + 1, width: Number(width), height: h, rx: Math.min(4, h / 2) }
    const active = index === activeIndex
    return (
      <g>
        <rect {...box} fill={active ? color : 'var(--app-track)'} />
        {active && <rect {...box} fill='url(#bar-hatch)' />}
      </g>
    )
  }
  return Segment
}

const ChartTooltip = ({ active, payload }: { active?: boolean; payload?: readonly { payload?: Bucket }[] }) => {
  const bucket = payload?.[0]?.payload
  if (!active || !bucket) return null
  const rows = [
    { label: 'Saved', value: bucket.saved, color: SAVED_COLOR },
    { label: 'Income', value: bucket.income, color: INCOME_COLOR },
    { label: 'Expenses', value: bucket.expenses, color: EXPENSES_COLOR },
  ]
  return (
    <div className='rounded-lg border border-line bg-panel px-3 py-2 text-xs shadow-lg'>
      <p className='text-ink-subtle mb-1'>{bucket.label}</p>
      {rows.map(r => (
        <p key={r.label} className='flex items-center gap-1.5'>
          <span className='size-1.5 rounded-full' style={{ background: r.color }} />
          {r.label}
          <span className='ml-auto pl-5 font-medium tabular-nums'>{fmt(r.value)}</span>
        </p>
      ))}
    </div>
  )
}

const Change = ({ now, before, goodWhenUp }: { now: number; before: number; goodWhenUp: boolean }) => {
  if (before <= 0) return <>none in the previous period</>
  const pct = ((now - before) / before) * 100
  const Icon = pct >= 0 ? TrendingUp : TrendingDown
  return (
    <>
      <span className={`inline-flex items-center gap-1 ${pct === 0 || pct > 0 === goodWhenUp ? 'text-pos' : 'text-peach-ink'}`}>
        <Icon size={13} aria-hidden='true' />{pct > 0 && '+'}{pct.toFixed(1)}%
      </span>{' '}
      vs previous period
    </>
  )
}

const Stat = ({ label, value, children }: { label: string; value: string; children: React.ReactNode }) => (
  <div className='min-w-0'>
    <p className='text-xs font-medium'>{label}</p>
    <p className='mt-1 text-xl sm:text-2xl font-semibold tracking-tight truncate' title={value}>{value}</p>
    <p className='mt-1 text-xs text-ink-subtle'>{children}</p>
  </div>
)

const BalanceOverviewCard = ({ transactions, byDay, previous, days, loading, rangeControl }: Props) => {
  const [view, setView] = useState<'bars' | 'lines'>('bars')
  const [hovered, setHovered] = useState<number | null>(null)

  const data = toBuckets(transactions, byDay)
  const { income, spending } = totals(transactions)
  const balance = income - spending
  const activeIndex = hovered ?? data.length - 1

  const count = (type: Transaction['type']) => {
    const n = transactions.filter(t => t.type === type).length
    return `${n} transaction${n === 1 ? '' : 's'}`
  }

  const axes = (
    <>
      <CartesianGrid vertical={false} stroke='var(--app-line)' />
      <XAxis dataKey='label' axisLine={false} tickLine={false} minTickGap={12} tick={{ fill: 'var(--app-ink-muted)', fontSize: 11 }} />
      <YAxis axisLine={false} tickLine={false} width={48} tickFormatter={fmtAxis} tick={{ fill: 'var(--app-ink-muted)', fontSize: 11 }} />
    </>
  )

  return (
    <section className='bg-panel border border-line-soft rounded-xl flex flex-col lg:flex-row min-w-0 overflow-hidden'>
      <div className='flex-1 min-w-0 p-4 sm:p-5 lg:shadow-[6px_0_16px_-10px_rgb(0_0_0/0.25)] lg:border-r border-line-soft'>
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div>
            <p className='text-3xl font-semibold tracking-tight'>{balance < 0 && '-'}{fmtCompact(Math.abs(balance))}</p>
            <h2 className='text-xs text-ink-subtle mt-1'>Balance overview: income minus expenses</h2>
          </div>
          <div className='flex items-center gap-2'>
            {rangeControl}
            <div className='flex h-10 rounded-lg border border-line p-0.5' role='group' aria-label='Chart type'>
              {([['bars', ChartColumn, 'Bar chart'], ['lines', ChartLine, 'Line chart']] as const).map(([key, Icon, label]) => (
                <button
                  key={key}
                  onClick={() => setView(key)}
                  aria-pressed={view === key}
                  aria-label={label}
                  title={label}
                  className={`w-9 flex items-center justify-center rounded-md transition-colors cursor-pointer ${view === key ? 'bg-control-hover text-ink' : 'text-ink-subtle hover:text-ink'}`}
                >
                  <Icon size={15} />
                </button>
              ))}
            </div>
          </div>
        </div>

        <ul className='flex flex-wrap sm:justify-end gap-x-4 gap-y-1 mt-3 text-xs'>
          {LEGEND.filter(l => view === 'bars' || !l.barsOnly).map(l => (
            <li key={l.label} className='flex items-center gap-1.5'>
              <span className='size-2 rounded-[2px]' style={{ background: l.color }} /> {l.label}
            </li>
          ))}
        </ul>

        <div className='h-60 mt-3'>
          {data.length === 0 ? (
            <div className='h-full flex items-center justify-center text-sm text-ink-subtle'>
              {loading ? 'Loading transactions…' : 'No data for this period'}
            </div>
          ) : (
            <ResponsiveContainer width='100%' height='100%'>
              {view === 'bars' ? (
                <BarChart
                  data={data}
                  stackOffset='sign'
                  barCategoryGap='14%'
                  margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
                  onMouseMove={(s) => setHovered(s.activeTooltipIndex == null ? null : Number(s.activeTooltipIndex))}
                  onMouseLeave={() => setHovered(null)}
                >
                  <defs>
                    <pattern id='bar-hatch' width='5' height='5' patternUnits='userSpaceOnUse' patternTransform='rotate(45)'>
                      <line x1='0' y1='0' x2='0' y2='5' stroke='var(--app-hatch)' strokeWidth='2' />
                    </pattern>
                  </defs>
                  {axes}
                  <ReferenceLine y={0} stroke='var(--app-line-strong)' />
                  <Tooltip cursor={false} content={<ChartTooltip />} />
                  <Bar dataKey='incomeSpent' stackId='flow' maxBarSize={64} isAnimationActive={false} shape={segment(INCOME_COLOR, activeIndex)} />
                  <Bar dataKey='saved' stackId='flow' maxBarSize={64} isAnimationActive={false} shape={segment(SAVED_COLOR, activeIndex)} />
                  <Bar dataKey='expensesDown' stackId='flow' maxBarSize={64} isAnimationActive={false} shape={segment(EXPENSES_COLOR, activeIndex)} />
                </BarChart>
              ) : (
                <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  {axes}
                  <Tooltip cursor={{ stroke: 'var(--app-line-strong)' }} content={<ChartTooltip />} />
                  <Line dataKey='income' stroke={INCOME_COLOR} strokeWidth={2} dot={data.length === 1} isAnimationActive={false} />
                  <Line dataKey='expenses' stroke={EXPENSES_COLOR} strokeWidth={2} strokeDasharray='6 3' dot={data.length === 1} isAnimationActive={false} />
                </LineChart>
              )}
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className='grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-col lg:justify-around gap-5 p-4 sm:p-5 lg:w-52 shrink-0 max-lg:border-t border-line-soft'>
        <Stat label='Total income' value={fmtCompact(income)}>
          {previous ? <Change now={income} before={previous.income} goodWhenUp /> : count('credit')}
        </Stat>
        <Stat label='Total expenses' value={fmtCompact(spending)}>
          {previous ? <Change now={spending} before={previous.spending} goodWhenUp={false} /> : count('debit')}
        </Stat>
        <Stat label='Average spent per day' value={fmtCompact(days ? spending / days : 0)}>
          {days ? `over ${days} day${days === 1 ? '' : 's'}` : 'No transactions yet'}
        </Stat>
      </div>
    </section>
  )
}

export default BalanceOverviewCard
