import Link from 'next/link'

type DashboardCardProps = {
  title: string
  subtitle?: React.ReactNode
  action?: { label: string; href: string }
  /** Any control for the header's right side (e.g. an "Add" button) */
  headerAction?: React.ReactNode
  className?: string
  children: React.ReactNode
}

const DashboardCard = ({ title, subtitle, action, headerAction, className = '', children }: DashboardCardProps) => {
  return (
    <section className={`bg-panel border border-line-soft rounded-xl p-4 sm:p-5 flex flex-col min-w-0 ${className}`}>
      {/* Wraps the action under the title once both no longer fit side by side (long translations) */}
      <div className='flex flex-wrap items-start justify-between gap-x-4 gap-y-2'>
        <div className='min-w-0 flex-[1_1_8rem]'>
          <h2 className='text-lg font-semibold leading-tight translated:leading-snug'>{title}</h2>
          {subtitle && <p className='text-xs text-ink-subtle mt-1'>{subtitle}</p>}
        </div>
        {headerAction}
        {action && (
          <Link
            href={action.href}
            className='shrink-0 border border-line hover:bg-control text-xs font-medium text-ink rounded-md px-3 py-1.5 transition-colors'
          >
            {action.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

export default DashboardCard
