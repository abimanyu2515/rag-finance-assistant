import DashboardCard from './DashboardCard'
import { fmt, fmtDayMonth } from '@/lib/dashboard'
import type { Transaction } from '@/types/transaction'

// Later rows fade out, like a list that continues beyond the card
const ROW_OPACITY = ['opacity-100', 'opacity-100', 'opacity-60', 'opacity-35']

const FraudAlertsCard = ({ transactions }: { transactions: Transaction[] }) => {
  const flagged = transactions.filter(t => t.isSuspicious && t.fraudReview !== 'confirmed')

  return (
    <DashboardCard
      title='Fraud Alerts'
      subtitle={flagged.length === 0 ? 'Nothing to review' : `${flagged.length} to review`}
      action={{ label: 'See all', href: '/fraud-detection' }}
    >
      {flagged.length === 0 ? (
        <div className='flex flex-1 items-center justify-center mt-5 rounded-lg bg-control py-8 text-sm text-pos'>
          No unusual payments to review
        </div>
      ) : (
        <ul className='mt-5 space-y-2'>
          {flagged.slice(0, 4).map((tx, i) => (
            <li key={tx._id} className={`text-sm bg-control rounded-md px-3 py-2.5 ${ROW_OPACITY[i]}`}>
              <div className='flex items-center gap-3'>
                <span className='text-ink-muted shrink-0'>{fmtDayMonth(tx.timestamp)}</span>
                <span className='flex-1 truncate'>{tx.merchant || 'Unknown'}</span>
                <span className='text-neg shrink-0'>{tx.type === 'debit' ? '-' : '+'}{fmt(tx.amount)}</span>
              </div>
              {tx.fraudReasons?.[0] && (
                <p className='mt-1 text-xs text-ink-muted first-letter:uppercase'>{tx.fraudReasons[0].text}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </DashboardCard>
  )
}

export default FraudAlertsCard
