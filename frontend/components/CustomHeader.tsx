'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bell, LogOut, Menu, Search } from 'lucide-react'
import { useSidebar } from '@/contexts/SidebarContext'
import { signOut, useSession } from 'next-auth/react'
import ThemeToggle from '@/components/ThemeToggle'
import LanguageSelect from '@/components/LanguageSelect'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"

const tile = 'h-10 shrink-0 flex items-center justify-center rounded-lg bg-panel hover:bg-control-hover text-ink transition-colors cursor-pointer'

const CustomHeader = ({ title }: { title: string }) => {
  const { data: session } = useSession()
  const name = session?.user?.name
  const email = session?.user?.email
  const { setIsDrawerOpen } = useSidebar()
  const router = useRouter()

  const search = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const q = String(new FormData(e.currentTarget).get('q') ?? '').trim()
    router.push(q ? `/transactions?q=${encodeURIComponent(q)}` : '/transactions')
  }

  return (
    <div className='flex w-full min-w-0 items-center justify-between gap-2 sm:gap-3 px-4'>
        {/* Phones only: the sidebar is hidden, so open it as a drawer */}
        <div className='flex md:hidden min-w-0 items-center gap-2'>
            <button onClick={() => setIsDrawerOpen(true)} className={`${tile} w-10`} aria-label='Open menu'>
              <Menu size={20} />
            </button>
            <p className='text-lg font-semibold truncate' aria-hidden='true'>{title}</p>
        </div>

        <form onSubmit={search} role='search' className='hidden md:flex flex-1 max-w-72 items-center gap-2.5 h-10 rounded-lg bg-panel px-3 border border-transparent focus-within:border-line-strong'>
            <Search size={18} className='shrink-0' aria-hidden='true' />
            <input
              name='q'
              aria-label='Search your latest transactions'
              placeholder='Quick search'
              className='w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-ink-subtle'
            />
        </form>

        <div className='flex shrink-0 items-center gap-2'>
            <Link href='/fraud-detection' className={`${tile} w-10 max-sm:hidden`} aria-label='Fraud alerts' title='Fraud alerts'>
              <Bell size={18} />
            </Link>
            <LanguageSelect />
            <ThemeToggle />

            <DropdownMenu>
              <DropdownMenuTrigger className={`${tile} gap-2.5 px-1.5 lg:pr-4`} aria-label='Account menu'>
                <span translate='no' className='notranslate size-7 rounded-full bg-brand text-on-brand text-sm font-semibold flex items-center justify-center'>
                  {name?.charAt(0).toUpperCase() || 'U'}
                </span>
                <span translate='no' className='notranslate hidden lg:block text-left max-w-44'>
                  <span className='block text-xs font-medium truncate'>{name}</span>
                  <span className='block text-[11px] text-ink-subtle truncate'>{email}</span>
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end' className='min-w-52 bg-panel border-line text-ink'>
                {(name || email) && (
                  <>
                    <DropdownMenuLabel translate='no' className='notranslate font-normal'>
                      <p className='text-sm font-medium truncate'>{name}</p>
                      <p className='text-xs text-ink-muted truncate'>{email}</p>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator className='bg-line' />
                  </>
                )}
                <DropdownMenuItem
                  className='cursor-pointer text-ink-2 focus:bg-control focus:text-ink'
                  onClick={() => signOut({ callbackUrl: '/sign-in' })}
                >
                  <LogOut className='size-4' />
                  Log Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
        </div>
    </div>
  )
}

export default CustomHeader
