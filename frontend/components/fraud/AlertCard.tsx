import { Ban, Check, Undo2 } from 'lucide-react'
import { avatarColor, fmt, initials } from '@/lib/dashboard'
import type { FraudReview, Transaction } from '@/types/transaction'

// Always India time, the same clock the reasons use ("at 2 AM"). Banks that send
// only a date are stored as 00:00 UTC, so no time is shown for those.
const formatWhen = (timestamp: string) => {
  const date = new Date(timestamp)
  const dateOnly = date.getTime() % 86_400_000 === 0
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
    ...(!dateOnly && { hour: 'numeric', minute: '2-digit' }),
  })
}

const buttonClass =
  'flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default'

type Props = {
  alert: Transaction
  busy: boolean
  onReview: (review: FraudReview | null) => void
}

const AlertCard = ({ alert, busy, onReview }: Props) => {
  const name = alert.merchant || 'Unknown'
  const reasons = alert.fraudReasons ?? []
  const strongest = Math.max(...reasons.map(r => r.contribution), 0.001)

  return (
    <article className='bg-control rounded-xl p-4 sm:p-5'>
      <div className='flex items-start gap-3'>
        <span translate='no'
          className='notranslate size-9 rounded-full flex items-center justify-center text-xs font-semibold text-black shrink-0'
          style={{ background: avatarColor(name) }}
        >
          {initials(name)}
        </span>
        <div className='flex-1 min-w-0'>
          <h3 translate={alert.merchant ? 'no' : undefined} className={`${alert.merchant ? 'notranslate ' : ''}font-medium wrap-break-word`}>{name}</h3>
          <p className='text-xs text-ink-muted mt-0.5'>
            {formatWhen(alert.timestamp)}{alert.category ? ` · ${alert.category}` : ''}
          </p>
        </div>
        <div className='text-right shrink-0 max-w-[45%]'>
          <p className='font-medium text-neg whitespace-nowrap'>-{fmt(alert.amount)}</p>
          {alert.fraudScore != null && (
            <p className='text-xs text-ink-muted mt-0.5' title='How unusual this payment is for you, from 0 to 100'>
              Unusual: {Math.round(alert.fraudScore * 100)}/100
            </p>
          )}
        </div>
      </div>

      <p className='text-xs text-ink-muted font-medium mt-4 mb-2'>Why it was flagged, strongest reason first</p>
      <ul className='space-y-2'>
        {reasons.map(r => (
          <li key={r.code} className='grid grid-cols-[minmax(0,1fr)_5rem] sm:grid-cols-[minmax(0,1fr)_10rem] items-center gap-3 text-sm'>
            <span className='text-ink-2 first-letter:uppercase'>{r.text}</span>
            <span className='h-1.5 rounded-sm bg-track overflow-hidden' aria-hidden='true'>
              <span
                className='block h-full rounded-sm hatch bg-neg'
                style={{ width: `${Math.max(4, (r.contribution / strongest) * 100)}%` }}
              />
            </span>
          </li>
        ))}
      </ul>

      <div className='flex flex-wrap gap-2 mt-4'>
        {alert.fraudReview ? (
          <button onClick={() => onReview(null)} disabled={busy} className={`${buttonClass} bg-panel hover:bg-control-hover text-ink-2 border border-line`}>
            <Undo2 size={16} /> Move back to review
          </button>
        ) : (
          <>
            <button onClick={() => onReview('confirmed')} disabled={busy} className={`${buttonClass} bg-neg/10 hover:bg-neg/20 text-neg`}>
              <Ban size={16} /> Report as fraud
            </button>
            <button onClick={() => onReview('dismissed')} disabled={busy} className={`${buttonClass} bg-panel hover:bg-control-hover text-ink-2 border border-line`}>
              <Check size={16} /> This was me
            </button>
          </>
        )}
      </div>
    </article>
  )
}

export default AlertCard
