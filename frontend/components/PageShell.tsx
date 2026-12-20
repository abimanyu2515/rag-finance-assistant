'use client'

import CustomHeader from '@/components/CustomHeader'
import { contentOffset, useSidebar } from '@/contexts/SidebarContext'

type PageShellProps = {
  title: string
  // Fill the viewport below the header instead of scrolling the page (used by the chat)
  fixed?: boolean
  // Keep the title for screen readers and phones only (the dashboard opens with its cards)
  hideTitle?: boolean
  children: React.ReactNode
}

const PageShell = ({ title, fixed = false, hideTitle = false, children }: PageShellProps) => {
  const { isCollapsed } = useSidebar()

  return (
    <>
      {/* The white behind the rounded corner continues the sidebar */}
      <div className={`fixed top-0 right-0 h-16 md:h-18 bg-chrome z-30 transition-all duration-300 ${contentOffset(isCollapsed, 'left')}`}>
        <div className='h-full flex items-center bg-surface md:rounded-tl-2xl'>
          <CustomHeader title={title} />
        </div>
      </div>

      {fixed ? (
        <div className={`fixed top-16 md:top-18 bottom-0 right-0 flex flex-col bg-surface transition-all duration-300 ${contentOffset(isCollapsed, 'left')}`}>
          <h1 className='sr-only'>{title}</h1>
          {children}
        </div>
      ) : (
        <div className={`bg-surface px-4 pb-4 pt-1 mt-16 md:mt-18 min-h-[calc(100dvh-4rem)] md:min-h-[calc(100dvh-4.5rem)] transition-all duration-300 ${contentOffset(isCollapsed, 'ml')}`}>
          <h1 className={hideTitle ? 'sr-only' : 'max-md:sr-only text-2xl font-semibold mt-3 mb-1'}>{title}</h1>
          {children}
        </div>
      )}
    </>
  )
}

export default PageShell
