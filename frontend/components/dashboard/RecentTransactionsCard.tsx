import DashboardCard from './DashboardCard'
import { avatarColor, fmt, fmtFullDate, initials } from '@/lib/dashboard'
import type { Transaction } from '@/types/transaction'

type Props = {
  transactions: Transaction[]
  className?: string
  emptyText?: string
}

const RecentTransactionsCard = ({ transactions, className, emptyText = 'No transactions in this period' }: Props) => (
  <DashboardCard title='Transaction history' action={{ label: 'View all', href: '/transactions' }} className={className}>
    <div className='mt-4 flex justify-between text-xs text-ink-subtle' aria-hidden='true'>
      <span>Name</span>
      <span>Amount</span>
    </div>
    {transactions.length === 0 && <p className='py-8 text-center text-sm text-ink-subtle'>{emptyText}</p>}
    <ul className='mt-3 space-y-3.5'>
      {transactions.slice(0, 7).map(tx => {
        const name = tx.merchant || 'Unknown'
        const isCredit = tx.type === 'credit'
        return (
          <li key={tx._id} className='flex items-center gap-3'>
            <span translate='no' className='notranslate size-9 shrink-0 rounded-lg flex items-center justify-center text-xs font-semibold text-black' style={{ background: avatarColor(name) }}>
              {initials(name)}
            </span>
            <div className='min-w-0 flex-1'>
              <p translate={tx.merchant ? 'no' : undefined} className={`${tx.merchant ? 'notranslate ' : ''}text-sm truncate`}>{name}</p>
              <p className='text-[11px] text-ink-subtle'>{fmtFullDate(tx.timestamp)}</p>
            </div>
            <div className='text-right shrink-0'>
              <p className='text-sm tabular-nums'>{isCredit ? '+' : '-'} {fmt(tx.amount)}</p>
              <p className={`text-[11px] ${tx.isSuspicious ? 'text-neg' : isCredit ? 'text-pos' : 'text-ink-subtle'}`}>
                {tx.isSuspicious ? (tx.fraudReview === 'confirmed' ? 'Confirmed fraud' : 'Suspicious') : tx.category || 'Uncategorized'}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  </DashboardCard>
)

export default RecentTransactionsCard
