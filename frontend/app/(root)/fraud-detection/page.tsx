'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import PageShell from '@/components/PageShell'
import DashboardCard from '@/components/dashboard/DashboardCard'
import AlertCard from '@/components/fraud/AlertCard'
import { useFraudAlerts } from '@/lib/useFraudAlerts'
import type { AlertStatus } from '@/types/fraud'
import type { FraudReview, Transaction } from '@/types/transaction'

const TABS: { key: AlertStatus; label: string; empty: string }[] = [
  { key: 'open', label: 'To review', empty: 'Nothing to review. No unusual payments are waiting for you.' },
  { key: 'confirmed', label: 'Confirmed fraud', empty: 'You haven’t reported any payment as fraud.' },
  { key: 'dismissed', label: 'Dismissed', empty: 'You haven’t dismissed any alerts.' },
]

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const FraudDetection = () => {
  const [tab, setTab] = useState<AlertStatus>('open')
  const { summary, alerts, error, refetch, review, rescan } = useFraudAlerts(tab)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)

  const setReview = async (alert: Transaction, verdict: FraudReview | null) => {
    const previous = alert.fraudReview
    setBusyId(alert._id)
    try {
      await review(alert._id, verdict)
      await refetch()
      const title =
        verdict === 'confirmed' ? 'Reported as fraud' :
        verdict === 'dismissed' ? 'Alert dismissed' : 'Moved back to review'
      toast.success(title, {
        description: verdict === 'confirmed'
          ? 'Recorded here only. Contact your bank to block the card or dispute the payment.'
          : undefined,
        action: { label: 'Undo', onClick: () => setReview({ ...alert, fraudReview: verdict }, previous) },
      })
    } catch (e) {
      toast.error('Couldn’t save your answer', { description: errorText(e) })
    } finally {
      setBusyId(null)
    }
  }

  const scan = async () => {
    setScanning(true)
    try {
      const { open } = await rescan()
      await refetch()
      toast.success('Scan finished', { description: open ? `${open} to review` : 'Nothing to review' })
    } catch (e) {
      toast.error('Scan failed', { description: errorText(e) })
    } finally {
      setScanning(false)
    }
  }

  const active = TABS.find(t => t.key === tab)!

  const emptyMessage = () => {
    if (tab === 'open' && summary?.state === 'learning') {
      return (
        <>
          <p className='text-ink-2'>Still learning your habits: {summary.debits} of {summary.debitsNeeded} payments so far.</p>
          <p className='mt-1'>
            Nothing has been checked yet. <Link href='/transactions' className='underline hover:text-ink'>Add more transactions</Link> to turn on alerts.
          </p>
        </>
      )
    }
    if (tab === 'open' && summary?.state === 'unscanned') {
      return <p>Your transactions haven’t been checked yet. Use “Scan again” above to check them.</p>
    }
    return <p>{active.empty}</p>
  }

  return (
    <PageShell title='Fraud Detection'>
      <div className='flex flex-wrap items-center justify-between gap-4 mb-6 lg:mb-8'>
        <p className='text-sm text-ink-muted max-w-xl'>
          Payments that don’t fit your usual spending. Unusual isn’t always fraud, so tell us which ones were you.
        </p>
        <button
          onClick={scan}
          disabled={scanning || !summary}
          className='flex items-center gap-2 bg-action hover:bg-action-hover text-on-action rounded-lg px-4 py-2.5 text-sm cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-default'
        >
          {scanning ? <Loader2 size={16} className='animate-spin' /> : <RefreshCw size={16} />}
          Scan again
        </button>
      </div>

      <DashboardCard title='Alerts' subtitle='Each payment is compared with your own earlier spending'>
        <div className='flex flex-wrap gap-2 mt-6 mb-4'>
          {TABS.map(t => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              aria-pressed={tab === t.key}
              className={`text-xs rounded-md px-3 py-1.5 transition-colors cursor-pointer ${
                tab === t.key ? 'bg-action text-on-action' : 'bg-control text-ink-2 hover:bg-control-hover'
              }`}
            >
              {t.label}{summary && ` (${summary.counts[t.key]})`}
            </button>
          ))}
        </div>

        {error ? (
          <div className='py-8 text-center text-sm text-ink-muted'>
            <p className='text-neg'>Couldn’t load your alerts: {error}</p>
            <button onClick={refetch} className='mt-3 bg-control hover:bg-control-hover text-ink-2 rounded-md px-3 py-1.5 cursor-pointer'>
              Try again
            </button>
          </div>
        ) : !alerts ? (
          <p className='py-8 text-center text-sm text-ink-subtle'>Loading alerts…</p>
        ) : alerts.length === 0 ? (
          <div className='py-8 text-center text-sm text-ink-muted'>{emptyMessage()}</div>
        ) : (
          <div className='space-y-3'>
            {alerts.map(alert => (
              <AlertCard key={alert._id} alert={alert} busy={busyId === alert._id} onReview={v => setReview(alert, v)} />
            ))}
            {summary && summary.counts[tab] > alerts.length && (
              <p className='pt-2 text-center text-xs text-ink-subtle'>Showing the latest {alerts.length} of {summary.counts[tab]}</p>
            )}
          </div>
        )}
      </DashboardCard>
    </PageShell>
  )
}

export default FraudDetection
