'use client'

import { useId, useState } from 'react'
import { ChevronRight, ListChecks, Loader2, TriangleAlert } from 'lucide-react'
import { fmt } from '@/lib/dashboard'
import type { Evidence, EvidenceFigure, EvidenceSection, EvidenceStep } from '@/types/chat'
import type { Transaction } from '@/types/transaction'

// Evidence days are plain India calendar days: format them in UTC so the browser's zone can't shift them
const fmtDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

// Transactions are timestamps: show the India day, the one the backend filters by
const fmtTxDay = (timestamp: string) =>
  new Date(timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

const fmtRange = (from: string | null, to: string | null) => {
  if (from && to) return from === to ? fmtDay(from) : `${fmtDay(from)} – ${fmtDay(to)}`
  if (from) return `From ${fmtDay(from)}`
  if (to) return `Up to ${fmtDay(to)}`
  return 'All dates'
}

// Month groups arrive as "2026-11"
const fmtLabel = (label: string) =>
  /^\d{4}-\d{2}$/.test(label)
    ? new Date(`${label}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    : label

const fmtCount = (n: number) => `${n.toLocaleString('en-IN')} transaction${n === 1 ? '' : 's'}`

const describeFilters = ({ type, category, merchant, min_amount, max_amount, suspicious_only }: EvidenceSection['filters']) =>
  [
    type && (type === 'debit' ? 'Spending' : 'Income'),
    category,
    merchant && `Merchant contains “${merchant}”`,
    min_amount != null && `${fmt(min_amount)} or more`,
    max_amount != null && `${fmt(max_amount)} or less`,
    suspicious_only && 'Suspicious only',
  ].filter(Boolean) as string[]

const describeTotals = ({ totals }: EvidenceFigure) =>
  [
    totals.debit && `${fmt(totals.debit.total)} out`,
    totals.credit && `${fmt(totals.credit.total)} in`,
  ].filter(Boolean).join(' · ')

type FigureProps = { figure: EvidenceFigure; label: string; accessToken: string }

// A figure with nothing to open: totals only
const StaticRow = ({ figure, label }: { figure: EvidenceFigure; label: string }) => (
  <li className='border-t border-dashed border-line flex items-center gap-2 py-2 pl-5.5 text-ink-2'>
    <span className='min-w-0 flex-1 wrap-break-word'>{label}</span>
    <span className='text-right'>
      <span className='block tabular-nums'>{describeTotals(figure)}</span>
      <span className='block text-[11px] text-ink-subtle'>{fmtCount(figure.count)}</span>
    </span>
  </li>
)

// One figure that opens into the transactions it was computed from
const FigureRow = (props: FigureProps) =>
  props.figure.query ? <OpenableRow {...props} /> : <StaticRow figure={props.figure} label={props.label} />

const OpenableRow = ({ figure, label, accessToken }: FigureProps) => {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Transaction[]>([])
  const [liveCount, setLiveCount] = useState<number | null>(null) // null = not loaded yet
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  const loadMore = async () => {
    setLoading(true)
    setFailed(false)
    try {
      const params = new URLSearchParams(Object.entries(figure.query ?? {}).map(([k, v]) => [k, String(v)]))
      params.set('offset', String(rows.length))
      const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/transactions/evidence?${params}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) throw new Error(`Request failed (${response.status})`)
      const page: { transactions: Transaction[]; count: number } = await response.json()
      setRows(prev => [...prev, ...page.transactions])
      setLiveCount(page.count)
    } catch (e) {
      console.error('Error loading the transactions behind an answer:', e)
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  const toggle = () => {
    if (!open && liveCount === null && !loading) loadMore()
    setOpen(!open)
  }

  return (
    <li className='border-t border-dashed border-line'>
      <button
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        className='flex w-full items-center gap-2 py-2 text-left text-ink-2 hover:text-ink transition-colors cursor-pointer'
      >
        <ChevronRight className={`size-3.5 shrink-0 text-ink-subtle transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className='min-w-0 flex-1 wrap-break-word'>{label}</span>
        <span className='text-right'>
          <span className='block tabular-nums'>{describeTotals(figure)}</span>
          <span className='block text-[11px] text-ink-subtle'>{fmtCount(figure.count)}</span>
        </span>
      </button>

      {open && (
        <div id={panelId} className='pb-3 pl-5.5'>
          {liveCount !== null && liveCount !== figure.count && (
            <p className='mb-2 text-ink-muted'>
              Your data has changed since this answer: {fmtCount(figure.count)} then, {liveCount.toLocaleString('en-IN')} now.
            </p>
          )}

          <ul className='space-y-1.5'>
            {rows.map(tx => (
              <li key={tx._id} className='flex items-baseline gap-3'>
                <div className='min-w-0 flex-1'>
                  <span translate={tx.merchant ? 'no' : undefined} className={`${tx.merchant ? 'notranslate ' : ''}text-ink-2 wrap-break-word`}>{tx.merchant || 'Unknown'}</span>
                  {tx.isSuspicious && (
                    <span className='ml-2 text-[10px] text-neg bg-neg/10 rounded px-1.5 py-0.5'>Suspicious</span>
                  )}
                  <span className='block text-[11px] text-ink-subtle'>
                    {fmtTxDay(tx.timestamp)} · {tx.category || 'Uncategorized'}
                  </span>
                </div>
                <span className={`whitespace-nowrap tabular-nums ${tx.type === 'credit' ? 'text-pos' : 'text-ink-2'}`}>
                  {tx.type === 'credit' ? '+' : '-'}{fmt(tx.amount)}
                </span>
              </li>
            ))}
          </ul>

          {loading && (
            <p role='status' className='mt-2 flex items-center gap-2 text-ink-muted'>
              <Loader2 className='size-3.5 animate-spin' /> Loading transactions…
            </p>
          )}
          {!loading && failed && (
            <p role='alert' className='mt-2 text-neg'>
              Couldn’t load the transactions.{' '}
              <button onClick={loadMore} className='underline cursor-pointer'>Try again</button>
            </p>
          )}
          {!loading && !failed && liveCount !== null && rows.length < liveCount && (
            <button onClick={loadMore} className='mt-2 text-brand-ink hover:underline cursor-pointer'>
              Show more ({rows.length} of {liveCount.toLocaleString('en-IN')})
            </button>
          )}
        </div>
      )}
    </li>
  )
}

const Section = ({ section, accessToken }: { section: EvidenceSection; accessToken: string }) => {
  const { readCount, count, groups } = section
  return (
    <div className='mt-2'>
      <p className='text-ink-muted'>
        {[fmtRange(section.from, section.to), ...describeFilters(section.filters)].join(' · ')}
      </p>
      {readCount != null && readCount < count && (
        <p className='text-ink-muted'>The assistant read the first {readCount} of {count.toLocaleString('en-IN')}.</p>
      )}
      {count === 0 ? (
        <p className='mt-1 text-ink-subtle'>No matching transactions.</p>
      ) : (
        <ul className='mt-1.5'>
          {groups.map(g => (
            <FigureRow key={g.label} figure={g} label={fmtLabel(g.label ?? '')} accessToken={accessToken} />
          ))}
          <FigureRow
            figure={section}
            label={!section.query && section.label ? section.label : groups.length ? 'All in this range' : 'Transactions'}
            accessToken={accessToken}
          />
        </ul>
      )}
    </div>
  )
}

const Step = ({ step, accessToken }: { step: EvidenceStep; accessToken: string }) => (
  <li className='border-t border-line-soft first:border-t-0 py-3 first:pt-0 last:pb-0'>
    <div className='flex flex-wrap items-baseline gap-x-2'>
      <span className='font-medium text-ink'>{step.title}</span>
      <code className='text-[11px] text-ink-subtle'>{step.tool}</code>
    </div>
    {step.failed && <p className='mt-1 text-neg'>This lookup failed, so it added nothing to the answer.</p>}
    {step.note && <p className='mt-1 text-ink-muted'>{step.note}</p>}
    {step.sections.map((s, i) => <Section key={i} section={s} accessToken={accessToken} />)}
  </li>
)

// Amounts in the answer that match no lookup and nothing the user said (backend number check)
const Unverified = ({ amounts }: { amounts: string[] }) => (
  <p role='note' className='mt-0.5 flex items-start gap-1.5 px-1 text-[11px] text-neg'>
    <TriangleAlert className='mt-px size-3.5 shrink-0' />
    <span className='min-w-0'>
      Couldn’t match {amounts.join(', ')} to your data. Check {amounts.length === 1 ? 'this figure' : 'these figures'} before relying on {amounts.length === 1 ? 'it' : 'them'}.
    </span>
  </p>
)

type Props = { evidence: Evidence; accessToken: string }

// The lookups behind an assistant answer: tools, date ranges and transactions
const ShowWork = ({ evidence, accessToken }: Props) => {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const { steps } = evidence
  const unverified = evidence.numbers?.unverified ?? []

  if (steps.length === 0) {
    return (
      <>
        <p className='mt-0.5 px-1 text-[11px] text-ink-subtle'>Answered without looking up your data</p>
        {unverified.length > 0 && <Unverified amounts={unverified} />}
      </>
    )
  }

  return (
    <>
      {unverified.length > 0 && <Unverified amounts={unverified} />}
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={panelId}
        className='mt-0.5 flex items-center gap-1.5 rounded-md px-1 py-1 text-xs text-ink-muted hover:text-ink transition-colors cursor-pointer'
      >
        <ListChecks className='size-3.5' />
        {open ? 'Hide work' : 'Show your work'} · {steps.length} lookup{steps.length === 1 ? '' : 's'}
      </button>
      {open && (
        <ol id={panelId} className='mt-1 w-full rounded-xl border border-line-soft bg-panel px-4 py-3 text-xs'>
          {steps.map((s, i) => <Step key={i} step={s} accessToken={accessToken} />)}
        </ol>
      )}
    </>
  )
}

export default ShowWork
