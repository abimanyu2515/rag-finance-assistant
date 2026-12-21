'use client'

import { useState } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtAxis, fmtCompact } from '@/lib/dashboard'
import type { ForecastOk, Scenario } from '@/types/cashflow'
import { ACTUAL_COLOR, BUFFER_COLOR, FORECAST_COLOR, SCENARIO_COLORS, fmtDay, fmtMonth, fmtSigned } from './shared'

type Row = {
  label: string
  actual?: number
  expected?: number
  band?: [number, number]
  [scenario: `s${number}`]: number | undefined
}

type Props = { forecast: ForecastOk; scenarios: Scenario[] }

const scenarioName = (s: Scenario) =>
  s.result.label ?? (s.input.mode === 'emi' ? `${fmtCompact(s.input.price)} on EMI` : `${fmtCompact(s.input.price)} now`)

const monthRows = (forecast: ForecastOk, scenarios: Scenario[]): Row[] => {
  const byDate = scenarios.map(s => new Map(s.result.daily.map(p => [p.date, p.expected])))
  return forecast.daily.map(d => {
    const row: Row = {
      label: fmtDay(d.date),
      actual: d.actual,
      expected: d.expected,
      band: d.low != null && d.high != null ? [d.low, d.high] : undefined,
    }
    scenarios.forEach((_, i) => { row[`s${i}`] = byDate[i].get(d.date) })
    return row
  })
}

const outlookRows = (forecast: ForecastOk, scenarios: Scenario[]): Row[] => {
  const now = forecast.balance.current
  const first: Row = { label: 'Today', actual: now, expected: now, band: [now, now] }
  scenarios.forEach((s, i) => { first[`s${i}`] = s.result.daily[0]?.expected })
  const byMonth = scenarios.map(s => new Map(s.result.monthly.map(p => [p.month, p.expected])))
  return [
    first,
    ...forecast.monthly.map(m => {
      const row: Row = { label: fmtMonth(m.month), expected: m.expected, band: [m.low, m.high] }
      scenarios.forEach((_, i) => { row[`s${i}`] = byMonth[i].get(m.month) })
      return row
    }),
  ]
}

const ChartTooltip = ({ active, payload, label, scenarios }: {
  active?: boolean
  payload?: readonly { payload?: Row }[]
  label?: string
  scenarios: Scenario[]
}) => {
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  const lines = [
    row.actual != null && { name: 'Actual', value: fmtSigned(row.actual, fmtCompact), color: ACTUAL_COLOR },
    row.expected != null && row.actual == null && { name: 'Expected', value: fmtSigned(row.expected, fmtCompact), color: FORECAST_COLOR },
    row.band && row.band[0] !== row.band[1] && {
      name: 'Likely range',
      value: `${fmtSigned(row.band[0], fmtCompact)} to ${fmtSigned(row.band[1], fmtCompact)}`,
      color: 'transparent',
    },
    ...scenarios.map((s, i) => row[`s${i}`] != null && {
      name: scenarioName(s), value: fmtSigned(row[`s${i}`]!, fmtCompact), color: SCENARIO_COLORS[i],
    }),
  ].filter(Boolean) as { name: string; value: string; color: string }[]
  return (
    <div className='rounded-lg border border-line bg-panel px-3 py-2 text-xs shadow-lg max-w-64'>
      <p className='text-ink-subtle mb-1'>{label}</p>
      {lines.map(l => (
        <p key={l.name} className='flex items-center gap-1.5'>
          <span className='size-1.5 shrink-0 rounded-full' style={{ background: l.color }} />
          <span className='truncate'>{l.name}</span>
          <span className='ml-auto pl-4 font-medium tabular-nums whitespace-nowrap'>{l.value}</span>
        </p>
      ))}
    </div>
  )
}

const LegendItem = ({ color, label, dashed, band }: { color: string; label: string; dashed?: boolean; band?: boolean }) => (
  <li className='flex items-center gap-1.5'>
    {band ? (
      <span className='w-4 h-2.5 rounded-[2px]' style={{ background: color, opacity: 0.25 }} />
    ) : (
      <span className='w-4 border-t-2' style={{ borderColor: color, borderStyle: dashed ? 'dashed' : 'solid' }} />
    )}
    {label}
  </li>
)

/** This month (actual, projected, band) and Next months (month ends), with the buffer and scenarios (AC-9). */
const ForecastChart = ({ forecast, scenarios }: Props) => {
  const [view, setView] = useState<'month' | 'outlook'>('month')
  const data = view === 'month' ? monthRows(forecast, scenarios) : outlookRows(forecast, scenarios)
  const todayLabel = view === 'month' ? fmtDay(forecast.today) : 'Today'

  return (
    <div>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <ul className='flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted'>
          {view === 'month' && <LegendItem color={ACTUAL_COLOR} label='Actual balance' />}
          <LegendItem color={FORECAST_COLOR} label='Expected' dashed />
          <LegendItem color={FORECAST_COLOR} label='Likely range (80%)' band />
          {forecast.buffer > 0 && <LegendItem color={BUFFER_COLOR} label={`Safety buffer ${fmtCompact(forecast.buffer)}`} dashed />}
          {scenarios.map((s, i) => <LegendItem key={s.id} color={SCENARIO_COLORS[i]} label={scenarioName(s)} />)}
        </ul>
        <div className='flex rounded-lg border border-line p-0.5 text-xs' role='group' aria-label='Chart period'>
          {([['month', 'This month'], ['outlook', 'Next months']] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setView(key)}
              aria-pressed={view === key}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${view === key ? 'bg-control-hover text-ink font-medium' : 'text-ink-subtle hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div
        className='h-72 mt-4'
        role='img'
        aria-label={
          view === 'month'
            ? `Balance this month: ${fmtCompact(forecast.balance.current)} today, expected ${fmtCompact(forecast.monthEnd.expected)} on ${fmtDay(forecast.monthEnd.date)}`
            : `Expected month end balances: ${forecast.monthly.map(m => `${fmtMonth(m.month)} ${fmtCompact(m.expected)}`).join(', ')}`
        }
      >
        <ResponsiveContainer width='100%' height='100%'>
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke='var(--app-line)' />
            <XAxis dataKey='label' axisLine={false} tickLine={false} minTickGap={16} tick={{ fill: 'var(--app-ink-muted)', fontSize: 11 }} />
            <YAxis axisLine={false} tickLine={false} width={56} tickFormatter={fmtAxis} tick={{ fill: 'var(--app-ink-muted)', fontSize: 11 }} domain={['auto', 'auto']} />
            <Tooltip cursor={{ stroke: 'var(--app-line-strong)' }} content={<ChartTooltip scenarios={scenarios} />} />
            <ReferenceLine x={todayLabel} stroke='var(--app-line-strong)' label={{ value: 'Today', position: 'insideTopLeft', fill: 'var(--app-ink-subtle)', fontSize: 10 }} />
            {forecast.buffer > 0 && (
              <ReferenceLine y={forecast.buffer} stroke={BUFFER_COLOR} strokeDasharray='4 4' ifOverflow='extendDomain' />
            )}
            <ReferenceLine y={0} stroke='var(--app-line-strong)' />
            <Area dataKey='band' stroke='none' fill={FORECAST_COLOR} fillOpacity={0.18} isAnimationActive={false} connectNulls />
            <Line dataKey='expected' stroke={FORECAST_COLOR} strokeWidth={2} strokeDasharray='6 4' dot={false} isAnimationActive={false} connectNulls />
            {view === 'month' && (
              <Line dataKey='actual' stroke={ACTUAL_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
            )}
            {scenarios.map((s, i) => (
              <Line key={s.id} dataKey={`s${i}`} stroke={SCENARIO_COLORS[i]} strokeWidth={2} dot={view === 'outlook'} isAnimationActive={false} connectNulls />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

export default ForecastChart
