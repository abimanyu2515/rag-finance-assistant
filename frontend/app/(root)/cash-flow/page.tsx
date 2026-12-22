'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, History, MessageSquare, Pencil, Scale, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import PageShell from '@/components/PageShell'
import DashboardCard from '@/components/dashboard/DashboardCard'
import AddDataMenu from '@/components/transactions/AddDataMenu'
import BalanceForm from '@/components/cashflow/BalanceForm'
import ForecastChart from '@/components/cashflow/ForecastChart'
import RecurringList from '@/components/cashflow/RecurringList'
import ScenarioCard from '@/components/cashflow/ScenarioCard'
import Simulator from '@/components/cashflow/Simulator'
import { SCENARIO_COLORS, VERDICT, VerdictChip, errorText, fmtDay, fmtDayYear, fmtMoment, fmtSigned } from '@/components/cashflow/shared'
import { fmt, fmtCompact } from '@/lib/dashboard'
import { useCashFlow } from '@/lib/useCashFlow'
import { MAX_SCENARIOS, type ForecastOk, type SavedBalance, type Scenario, type ScenarioInput, type Verdict } from '@/types/cashflow'

const Loading = () => (
  <div className='space-y-4' aria-busy='true' aria-label='Loading your forecast'>
    <div className='h-36 rounded-xl bg-panel animate-pulse' />
    <div className='h-96 rounded-xl bg-panel animate-pulse' />
  </div>
)

/** Current balance, with an inline edit (AC-1). */
const BalanceBlock = ({ balance, onSave }: { balance: SavedBalance; onSave: (amount: number) => Promise<void> }) => {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <div className='min-w-0 sm:min-w-72'>
        <BalanceForm
          initial={balance.current}
          submitLabel='Update'
          onSubmit={async (amount) => {
            await onSave(amount)
            setEditing(false)
            toast.success('Balance updated')
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    )
  }
  const moved = balance.asOf && balance.current !== balance.amount
  return (
    <div className='min-w-0'>
      <p className='text-xs font-medium text-ink-muted flex items-center gap-1.5'><Wallet size={14} aria-hidden='true' /> Current balance</p>
      <div className='flex flex-wrap items-center gap-x-2 mt-1'>
        <p className={`text-3xl font-semibold tracking-tight tabular-nums ${balance.current < 0 ? 'text-neg' : ''}`}>{fmtSigned(balance.current, fmt)}</p>
        <button
          onClick={() => setEditing(true)}
          className='size-8 shrink-0 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-control-hover transition-colors cursor-pointer'
          aria-label='Change your balance'
          title='Change'
        >
          <Pencil className='size-4' />
        </button>
      </div>
      {balance.asOf && (
        <p className='text-xs text-ink-subtle mt-1'>
          You entered {fmtSigned(balance.amount, fmtCompact)} on {fmtMoment(balance.asOf)}
          {moved ? ', kept current with the transactions since' : ''}
        </p>
      )}
    </div>
  )
}

const Headline = ({ forecast, onSave }: { forecast: ForecastOk; onSave: (amount: number) => Promise<void> }) => {
  const { monthEnd, lowest, verdict, buffer } = forecast
  const ranged = monthEnd.low !== monthEnd.high
  return (
    <section className='bg-panel border border-line-soft rounded-xl p-4 sm:p-5 grid gap-6 md:grid-cols-3 md:divide-x divide-line-soft'>
      <BalanceBlock balance={forecast.balance} onSave={onSave} />
      <div className='min-w-0 md:pl-6'>
        <p className='text-xs font-medium text-ink-muted flex items-center gap-1.5'><CalendarClock size={14} aria-hidden='true' /> Expected on {fmtDay(monthEnd.date)}</p>
        <p className={`text-3xl font-semibold tracking-tight tabular-nums mt-1 ${monthEnd.expected < 0 ? 'text-neg' : ''}`}>{fmtSigned(monthEnd.expected, fmtCompact)}</p>
        <p className='text-xs text-ink-subtle mt-1'>
          {ranged
            ? <>Likely between <span className='tabular-nums text-ink-muted'>{fmtSigned(monthEnd.low, fmtCompact)}</span> and <span className='tabular-nums text-ink-muted'>{fmtSigned(monthEnd.high, fmtCompact)}</span> (80% range)</>
            : 'Today is the last day of the month'}
        </p>
      </div>
      <div className='min-w-0 md:pl-6'>
        <p className='text-xs font-medium text-ink-muted flex items-center gap-1.5'><Scale size={14} aria-hidden='true' /> Next 6 months</p>
        <div className='mt-2'><VerdictChip verdict={verdict} /></div>
        <p className='text-xs text-ink-subtle mt-2'>
          Your balance {VERDICT[verdict].text}. Lowest point {fmtSigned(lowest.balance, fmtCompact)} on {fmtDayYear(lowest.date)}
          {buffer > 0 ? `; buffer ${fmtCompact(buffer)}, one month of bills.` : '.'}
        </p>
      </div>
    </section>
  )
}

const NoBalance = ({ onSave }: { onSave: (amount: number) => Promise<void> }) => (
  <section className='bg-panel border border-line-soft rounded-xl overflow-hidden grid md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]'>
    <div className='p-6 sm:p-8 bg-brand/5 border-b md:border-b-0 md:border-r border-line-soft'>
      <span className='size-12 rounded-xl bg-brand text-on-brand flex items-center justify-center'><Wallet size={22} /></span>
      <h2 className='text-xl font-semibold mt-4'>Start with your bank balance</h2>
      <p className='text-sm text-ink-muted mt-2 max-w-md'>
        Type it in once. We keep it current from the transactions that come in after that, find your regular bills
        and salary, and show where your balance is heading by the end of the month.
      </p>
      <ol className='mt-5 space-y-2 text-sm text-ink-2'>
        <li className='flex gap-2'><span className='font-semibold text-brand-ink'>1</span> Your balance today, from your bank app</li>
        <li className='flex gap-2'><span className='font-semibold text-brand-ink'>2</span> We spot bills, subscriptions and salary that repeat</li>
        <li className='flex gap-2'><span className='font-semibold text-brand-ink'>3</span> Test a purchase before you buy it</li>
      </ol>
    </div>
    <div className='p-6 sm:p-8 flex flex-col justify-center'>
      <BalanceForm onSubmit={async (amount) => { await onSave(amount); toast.success('Balance saved') }} />
    </div>
  </section>
)

const NotEnoughHistory = ({ balance, historyDays, onSave, onData }: {
  balance: SavedBalance
  historyDays: number
  onSave: (amount: number) => Promise<void>
  onData: () => void
}) => (
  <div className='space-y-4'>
    <section className='bg-panel border border-line-soft rounded-xl p-4 sm:p-5'>
      <BalanceBlock balance={balance} onSave={onSave} />
    </section>
    <section className='bg-panel border border-line-soft rounded-xl py-12 px-6 flex flex-col items-center text-center'>
      <span className='size-12 rounded-full bg-control flex items-center justify-center text-ink-muted'><History size={22} /></span>
      <h2 className='mt-3 font-semibold'>Need about 2 months of transactions to forecast</h2>
      <p className='mt-1 text-sm text-ink-muted max-w-md'>
        {historyDays > 0 ? `Your transactions go back ${historyDays} day${historyDays === 1 ? '' : 's'}. ` : 'You have no transactions yet. '}
        Connect a bank or load demo data to see the forecast now.
      </p>
      <div className='mt-4'><AddDataMenu onChange={onData} /></div>
    </section>
  </div>
)

const CashFlowPage = () => {
  const { forecast, error, refetch, saveBalance, ignore, restore, simulate } = useCashFlow()
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [baseline, setBaseline] = useState<Verdict>('green')
  const nextId = useRef(1)
  const scenariosRef = useRef(scenarios)
  useEffect(() => { scenariosRef.current = scenarios }, [scenarios])

  // When the forecast changes (balance, ignore, restore), run the scenarios on screen again
  const ok = forecast?.status === 'ok' ? forecast : null
  useEffect(() => {
    const current = scenariosRef.current
    if (!ok || current.length === 0) return
    let cancelled = false
    simulate(current.map(s => s.input))
      .then(r => {
        if (cancelled) return
        setBaseline(r.baseline.verdict)
        setScenarios(current.map((s, i) => ({ ...s, result: r.scenarios[i] })))
      })
      .catch(e => toast.error('Couldn’t update your scenarios', { description: errorText(e) }))
    return () => { cancelled = true }
  }, [ok, simulate])

  const run = useCallback(async (input: ScenarioInput) => {
    const inputs = [...scenariosRef.current.map(s => s.input), input]
    const r = await simulate(inputs)
    setBaseline(r.baseline.verdict)
    setScenarios([...scenariosRef.current, { id: nextId.current++, input, result: r.scenarios[inputs.length - 1] }])
  }, [simulate])

  const onIgnore = async (key: string, label: string) => {
    try {
      await ignore(key, label)
      toast.success(`${label} is now counted as everyday spending`)
    } catch (e) {
      toast.error('Couldn’t ignore it', { description: errorText(e) })
    }
  }
  const onRestore = async (key: string, label: string) => {
    try {
      await restore(key)
      toast.success(`${label} is back`)
    } catch (e) {
      toast.error('Couldn’t restore it', { description: errorText(e) })
    }
  }

  let body: React.ReactNode
  if (error && !forecast) {
    body = (
      <div className='bg-panel border border-line-soft rounded-xl py-12 text-center text-sm text-ink-muted'>
        <p className='text-neg'>Couldn’t load your forecast: {error}</p>
        <button onClick={refetch} className='mt-3 bg-control hover:bg-control-hover text-ink-2 rounded-md px-3 py-1.5 cursor-pointer'>Try again</button>
      </div>
    )
  } else if (!forecast) {
    body = <Loading />
  } else if (forecast.status === 'no_balance') {
    body = <NoBalance onSave={saveBalance} />
  } else if (forecast.status === 'not_enough_history') {
    body = <NotEnoughHistory balance={forecast.balance} historyDays={forecast.historyDays} onSave={saveBalance} onData={refetch} />
  } else {
    const debits = forecast.recurring.filter(r => r.type === 'debit').length
    const credits = forecast.recurring.length - debits
    body = (
      <div className='space-y-6'>
        <Headline forecast={forecast} onSave={saveBalance} />

        <DashboardCard
          title='Where your balance is heading'
          subtitle={`Everyday spending about ${fmtCompact(forecast.spending.weekday)} a weekday and ${fmtCompact(forecast.spending.weekend)} a weekend day, from ${fmtDay(forecast.spending.from)} to ${fmtDay(forecast.spending.to)}`}
        >
          <div className='mt-4'><ForecastChart forecast={forecast} scenarios={scenarios} /></div>
        </DashboardCard>

        <DashboardCard
          title='Can I afford this?'
          subtitle={`Test up to ${MAX_SCENARIOS} purchases against your forecast. Nothing is saved.`}
        >
          <div className='grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] mt-4'>
            <Simulator
              disabled={scenarios.length >= MAX_SCENARIOS}
              disabledReason={`Remove one of the ${MAX_SCENARIOS} scenarios to test another`}
              onRun={run}
            />
            {scenarios.length === 0 ? (
              <div className='rounded-xl border border-dashed border-line flex flex-col items-center justify-center text-center p-6 min-h-48'>
                <p className='font-medium'>Try “a ₹60,000 phone on 12 month EMI”</p>
                <p className='text-sm text-ink-muted mt-1 max-w-sm'>
                  You’ll get the instalment, the total cost, and the lowest your balance would go, judged against a safety
                  buffer of {fmtCompact(forecast.buffer)}.
                </p>
              </div>
            ) : (
              <div className='grid gap-3 md:grid-cols-2 2xl:grid-cols-3 content-start'>
                {scenarios.map((s, i) => (
                  <ScenarioCard
                    key={s.id}
                    scenario={s}
                    color={SCENARIO_COLORS[i]}
                    baseline={baseline}
                    monthlyIncome={forecast.monthlyIncome}
                    buffer={forecast.buffer}
                    onRemove={() => setScenarios(list => list.filter(x => x.id !== s.id))}
                  />
                ))}
              </div>
            )}
          </div>
        </DashboardCard>

        <DashboardCard
          title='Regular payments'
          subtitle={forecast.recurring.length
            ? `${debits} going out, ${credits} coming in · found in your last 6 months`
            : 'Found from your last 6 months'}
        >
          <RecurringList
            recurring={forecast.recurring}
            ignored={forecast.ignored}
            onIgnore={(s) => onIgnore(s.key, s.label)}
            onRestore={(i) => onRestore(i.seriesKey, i.label)}
          />
        </DashboardCard>
      </div>
    )
  }

  return (
    <PageShell title='Cash Flow'>
      <div className='flex flex-wrap items-center justify-between gap-4 mb-6'>
        <p className='text-sm text-ink-muted max-w-xl'>
          Your balance at the end of the month, worked out from your regular payments and everyday spending. Ask before you buy.
        </p>
        <Link href='/ai-assistant' className='flex items-center gap-2 bg-panel hover:bg-control-hover text-ink rounded-lg px-4 py-2.5 text-sm transition-colors'>
          <MessageSquare size={16} /> Ask the assistant
        </Link>
      </div>
      {body}
    </PageShell>
  )
}

export default CashFlowPage
