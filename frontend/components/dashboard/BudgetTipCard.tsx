import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import BlockArt from '@/components/BlockArt'
import { fmtCompact, spendByCategory, totals } from '@/lib/dashboard'
import type { BudgetsResponse } from '@/types/budget'
import type { Transaction } from '@/types/transaction'

// One tip from the user's own numbers: their biggest category, and whether it has a budget
const BudgetTipCard = ({ transactions, budgets }: { transactions: Transaction[]; budgets: BudgetsResponse | null }) => {
  const top = spendByCategory(transactions).sorted[0]
  const total = totals(transactions).spending
  const hasBudget = !!top && !!budgets?.budgets.some(b => b.category?.toLowerCase() === top[0].toLowerCase())
  const budgetNote = !budgets ? '' : hasBudget ? ' You have a budget for it.' : ' It has no budget yet.'

  return (
    <section className='relative overflow-hidden bg-panel border border-line-soft rounded-xl p-4 sm:p-5 min-w-0'>
      <div className='h-full flex flex-col pr-24'>
        <h2 className='text-lg font-semibold leading-tight translated:leading-snug'>
          {top ? `${top[0]} is your biggest expense` : 'Plan your spending'}
        </h2>
        <p className='text-xs text-ink-2 mt-2 leading-relaxed'>
          {top
            ? `${fmtCompact(top[1])}, or ${Math.round((top[1] / total) * 100)}% of what you spent in this period.${budgetNote}`
            : 'Set a monthly limit and goals to save toward.'}
        </p>
        <Link href='/budgets' className='mt-auto pt-4 inline-flex w-fit items-center gap-1 text-sm font-medium hover:underline underline-offset-4'>
          {top && budgets && !hasBudget ? 'Set a budget' : 'View budgets'} <ChevronRight size={15} />
        </Link>
      </div>
      <BlockArt className='absolute right-4 bottom-4 w-20' />
    </section>
  )
}

export default BudgetTipCard
