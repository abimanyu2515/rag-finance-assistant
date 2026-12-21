'use client'

import { useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import PageShell from '@/components/PageShell'
import BalanceOverviewCard from '@/components/dashboard/BalanceOverviewCard'
import BudgetTipCard from '@/components/dashboard/BudgetTipCard'
import CashFlowCard from '@/components/dashboard/CashFlowCard'
import CostAnalysisCard from '@/components/dashboard/CostAnalysisCard'
import FinancialHealthCard from '@/components/dashboard/FinancialHealthCard'
import FraudAlerts from '@/components/dashboard/FraudAlerts'
import GoalTrackerCard from '@/components/dashboard/GoalTrackerCard'
import QuickActionsCard from '@/components/dashboard/QuickActionsCard'
import RangeSelect from '@/components/dashboard/RangeSelect'
import RecentTransactionsCard from '@/components/dashboard/RecentTransactionsCard'
import SpendingLimitCard from '@/components/dashboard/SpendingLimitCard'
import { RANGES, type RangeKey, applyRange } from '@/lib/dashboard'
import { useBudgets } from '@/lib/useBudgets'
import { useTransactions } from '@/lib/useTransactions'

const Dashboard = () => {
  const { data: session } = useSession()
  const { transactions: txList, loading } = useTransactions()
  const { budgets, goals, error: budgetsError } = useBudgets()
  const [range, setRange] = useState<RangeKey>('all')

  const { filtered, rangeLabel, previous, days } = useMemo(() => applyRange(txList, range), [txList, range])

  return (
    <PageShell title='Dashboard' hideTitle>
      <div className='grid gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]'>
        <div className='flex flex-col gap-4 min-w-0'>
          <BalanceOverviewCard
            transactions={filtered}
            byDay={range === '7d' || range === 'month' || range === '30d'}
            previous={previous}
            days={days}
            loading={loading}
            rangeControl={<RangeSelect value={range} onChange={setRange} label={RANGES.find(r => r.key === range)!.label} />}
          />
          <div className='grid gap-4 md:grid-cols-2'>
            <SpendingLimitCard budgets={budgets} error={budgetsError} />
            <BudgetTipCard transactions={filtered} budgets={budgets} />
          </div>
          <div className='flex-1 grid gap-4 md:grid-cols-2 min-[87.5rem]:grid-cols-3'>
            <CostAnalysisCard transactions={filtered} rangeLabel={rangeLabel} />
            <FinancialHealthCard transactions={filtered} rangeLabel={rangeLabel} />
            <GoalTrackerCard goals={goals} error={budgetsError} className='md:max-[87.5rem]:col-span-2' />
          </div>
        </div>

        <div className='grid gap-4 md:max-xl:grid-cols-2 xl:flex xl:flex-col min-w-0'>
          <QuickActionsCard goals={goals} goalsError={budgetsError} name={session?.user?.name}>
            <FraudAlerts transactions={filtered} />
          </QuickActionsCard>
          <CashFlowCard />
          <RecentTransactionsCard
            transactions={filtered}
            className='xl:flex-1'
            emptyText={loading ? 'Loading transactions…' : txList.length ? undefined : 'No transactions yet. Open “View all” to load demo data or connect a bank.'}
          />
        </div>
      </div>
    </PageShell>
  )
}

export default Dashboard
