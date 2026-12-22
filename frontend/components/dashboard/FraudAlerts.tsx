import Link from 'next/link'
import { avatarColor, fmtCompact, fmtDayMonth, initials } from '@/lib/dashboard'
import type { Transaction } from '@/types/transaction'

// Open alerts in the selected period; a section inside QuickActionsCard
const FraudAlerts = ({ transactions }: { transactions: Transaction[] }) => {
  const flagged = transactions.filter(t => t.isSuspicious && t.fraudReview !== 'confirmed')

  return (
    <div className='mt-5'>
      <div className='flex items-center justify-between gap-3 text-xs font-medium'>
        <h3>Payments to review{flagged.length > 0 && ` (${flagged.length})`}</h3>
        <Link href='/fraud-detection' className='text-ink-muted hover:text-ink hover:underline'>See all</Link>
      </div>
      {flagged.length === 0 ? (
        <p className='mt-3 rounded-lg bg-control px-3 py-3 text-xs text-ink-muted'>No unusual payments to review</p>
      ) : (
        <ul className='mt-3 space-y-3'>
          {flagged.slice(0, 3).map(tx => {
            const name = tx.merchant || 'Unknown'
            const reason = tx.fraudReasons?.[0]?.text
            return (
              <li key={tx._id} className='flex items-center gap-3'>
                <span translate='no' className='notranslate size-9 shrink-0 rounded-lg flex items-center justify-center text-xs font-semibold text-black' style={{ background: avatarColor(name) }}>
                  {initials(name)}
                </span>
                <div className='min-w-0 flex-1'>
                  <p translate={tx.merchant ? 'no' : undefined} className={`${tx.merchant ? 'notranslate ' : ''}text-sm truncate`}>{name}</p>
                  <p className='text-[11px] text-ink-subtle truncate first-letter:uppercase' title={reason}>
                    {reason ?? fmtDayMonth(tx.timestamp)}
                  </p>
                </div>
                <span className='text-sm text-neg shrink-0'>{tx.type === 'debit' ? '-' : '+'}{fmtCompact(tx.amount)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default FraudAlerts
