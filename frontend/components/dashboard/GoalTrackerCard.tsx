import Link from 'next/link'
import { Plus, Target } from 'lucide-react'
import DashboardCard from './DashboardCard'
import { fillPct, fmtDay } from '@/components/budgets/fields'
import { fmtCompact } from '@/lib/dashboard'
import type { Goal } from '@/types/budget'

const SHOWN = 4

const FILL: Record<Goal['state'], string> = { active: 'bg-brand', reached: 'bg-brand', missed: 'bg-neg' }

const caption = (g: Goal) =>
  g.state === 'reached' ? 'Reached'
    : g.state === 'missed' ? `Missed on ${fmtDay(g.deadline)}`
      : `${g.monthsLeft} month${g.monthsLeft === 1 ? '' : 's'} left`

const GoalTrackerCard = ({ goals, error, className }: { goals: Goal[] | null; error: string | null; className?: string }) => {
  // Active goals first, nearest deadline first
  const list = [...(goals ?? [])].sort((a, b) =>
    Number(b.state === 'active') - Number(a.state === 'active') || a.deadline.localeCompare(b.deadline))

  return (
    <DashboardCard
      title='Goal tracker'
      subtitle={goals ? `${goals.length} goal${goals.length === 1 ? '' : 's'}` : 'Your savings goals'}
      className={className}
      headerAction={
        <Link href='/budgets' className='shrink-0 flex items-center gap-1 border border-line hover:bg-control text-xs font-medium rounded-md px-3 py-1.5 transition-colors'>
          <Plus size={13} /> Add goals
        </Link>
      }
    >
      {list.length === 0 ? (
        <div className='flex flex-1 flex-col items-center justify-center py-8 text-center text-sm text-ink-muted'>
          <Target size={22} className='mb-2' aria-hidden='true' />
          {goals ? 'Pick something to save for and track it here.' : error ? 'Couldn’t load your goals.' : 'Loading…'}
        </div>
      ) : (
        <ul className='mt-5 space-y-4'>
          {list.slice(0, SHOWN).map(g => (
            <li key={g._id} className='flex items-center gap-3'>
              <span className='size-11 shrink-0 rounded-lg bg-control flex items-center justify-center'>
                <Target size={18} aria-hidden='true' />
              </span>
              <div className='flex-1 min-w-0'>
                <p className='truncate text-sm font-medium' title={g.name}>{g.name}</p>
                <div
                  className='mt-1 h-3 rounded-sm bg-track overflow-hidden'
                  role='progressbar'
                  aria-label={`${g.name} saved`}
                  aria-valuenow={Math.round(fillPct(g.saved, g.targetAmount))}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className={`h-full rounded-sm hatch ${FILL[g.state]}`} style={{ width: `${fillPct(g.saved, g.targetAmount)}%` }} />
                </div>
                <p className='mt-1 flex flex-wrap justify-between gap-x-2 text-[11px] text-ink-subtle'>
                  <span>{caption(g)}</span>
                  <span><span className='text-ink'>{fmtCompact(g.saved)}</span>/{fmtCompact(g.targetAmount)}</span>
                </p>
              </div>
            </li>
          ))}
          {list.length > SHOWN && (
            <li><Link href='/budgets' className='text-xs font-medium text-ink-2 hover:underline'>See all {list.length} goals</Link></li>
          )}
        </ul>
      )}
    </DashboardCard>
  )
}

export default GoalTrackerCard
