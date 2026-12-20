import Link from 'next/link'
import { History, MessageSquare, PiggyBank, Shield } from 'lucide-react'
import DashboardCard from './DashboardCard'
import { fmtCompact } from '@/lib/dashboard'
import type { Goal } from '@/types/budget'

const ACTIONS = [
  { label: 'Ask AI', href: '/ai-assistant', Icon: MessageSquare },
  { label: 'Budgets', href: '/budgets', Icon: PiggyBank },
  { label: 'Alerts', href: '/fraud-detection', Icon: Shield },
  { label: 'History', href: '/transactions', Icon: History },
]

type Props = {
  goals: Goal[] | null
  goalsError: string | null
  name?: string | null
  children: React.ReactNode
}

// Green savings card, shortcuts, and whatever the page puts below them (the fraud alerts)
const QuickActionsCard = ({ goals, goalsError, name, children }: Props) => {
  const saved = (goals ?? []).reduce((s, g) => s + g.saved, 0)
  const target = (goals ?? []).reduce((s, g) => s + g.targetAmount, 0)

  return (
    <DashboardCard title='My savings' subtitle='Quick actions'>
      <div className='relative mt-4 h-40 overflow-hidden rounded-lg bg-brand text-on-brand p-4 flex flex-col'>
        <span className='absolute -right-16 -top-20 size-56 rounded-full bg-white/10' aria-hidden='true' />
        <span className='absolute inset-0 hatch opacity-40' aria-hidden='true' />
        <div className='relative flex items-center justify-between text-xs font-medium'>
          Saved toward goals
          <span className='text-sm font-extrabold tracking-tight'>QueryFi</span>
        </div>
        <p className='relative mt-auto text-2xl font-semibold tracking-tight'>{goals ? fmtCompact(saved) : goalsError ? 'Unavailable' : '…'}</p>
        <div className='relative mt-2 flex items-center justify-between gap-3 text-xs font-medium'>
          <span className='truncate'>{name}</span>
          <span className='shrink-0'>{goals && (goals.length ? `of ${fmtCompact(target)}` : 'No goals yet')}</span>
        </div>
      </div>

      <nav className='mt-4 grid grid-cols-4 gap-2' aria-label='Quick actions'>
        {ACTIONS.map(({ label, href, Icon }) => (
          <Link key={href} href={href} className='group flex flex-col items-center gap-1.5 text-xs font-medium'>
            <span className='w-full h-11 rounded-lg border border-line flex items-center justify-center group-hover:bg-control transition-colors'>
              <Icon size={18} aria-hidden='true' />
            </span>
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </DashboardCard>
  )
}

export default QuickActionsCard
