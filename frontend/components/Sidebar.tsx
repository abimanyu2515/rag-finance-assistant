'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeftRight, ChartSpline, LayoutDashboard, PiggyBank, ShieldAlert, ChevronsLeft, ChevronsRight, Sparkles, X } from 'lucide-react';
import { useSidebar } from '@/contexts/SidebarContext';
import ChatHistory from './ChatHistory';
import { Conversation } from '@/types/chat';
import { useSession } from 'next-auth/react';
import { toast } from 'sonner';

interface NavItem {
  name: string;
  icon: React.ReactNode;
  href: string;
}

// Two-tone icons: solid outline over a faint fill of the same color
const duotone = { size: 18, strokeWidth: 1.9, fill: 'currentColor', fillOpacity: 0.22 };

const API_BASE_URL = `${process.env.NEXT_PUBLIC_BACKEND_URL}/api`;

const Sidebar = () => {
  const {data: session} = useSession();
  const ACCESS_TOKEN = (session as { accessToken?: string } | undefined)?.accessToken;

  const { isCollapsed, setIsCollapsed, isDrawerOpen, setIsDrawerOpen } = useSidebar();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [promoHidden, setPromoHidden] = useState(false);
  const pathname = usePathname();

  const navItems: NavItem[] = [
    { name: 'Dashboard', icon: <LayoutDashboard {...duotone} />, href: '/dashboard' },
    { name: 'Transactions', icon: <ArrowLeftRight {...duotone} />, href: '/transactions' },
    { name: 'Fraud Detection', icon: <ShieldAlert {...duotone} />, href: '/fraud-detection' },
    { name: 'Budgets & Goals', icon: <PiggyBank {...duotone} />, href: '/budgets' },
    { name: 'Cash Flow', icon: <ChartSpline {...duotone} />, href: '/cash-flow' },
    { name: 'AI Assistant', icon: <Sparkles {...duotone} />, href: '/ai-assistant' },
  ];

  const loadConversations = useCallback(async () => {
    if (!ACCESS_TOKEN) return;

    setLoadingConversations(true);
    try {
      const response = await fetch(`${API_BASE_URL}/conversations`, {
        headers: { Authorization: `Bearer ${ACCESS_TOKEN}` }
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      const data = await response.json();
      setConversations(data);
    } catch (error) {
      console.error('Error loading conversations:', error);
      toast.error('Couldn’t load your conversations', { description: 'Check that the backend is running, then reopen the assistant.' });
    } finally {
      setLoadingConversations(false);
    }
  }, [ACCESS_TOKEN]);

  const deleteConversation = async (conversationId: string) => {
    if (!ACCESS_TOKEN) return;
    try {
      const response = await fetch(`${API_BASE_URL}/conversations/${conversationId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ACCESS_TOKEN}` }
      });

      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      setConversations((prev) => prev.filter((c) => c._id !== conversationId));
      if (currentConversationId === conversationId) {
        setCurrentConversationId(null);
        window.dispatchEvent(new CustomEvent('ai-chat:new-conversation'));
      }
      window.dispatchEvent(new CustomEvent('ai-chat:refresh-conversations'));
      toast.success('Conversation deleted');
    } catch (error) {
      console.error('Error deleting conversation:', error);
      toast.error('Couldn’t delete the conversation', { description: 'Please try again.' });
    }
  };

  useEffect(() => {
    if (pathname === '/ai-assistant') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-navigate; only the loading flag is set before the await
      loadConversations();
    }
  }, [pathname, loadConversations]);

  useEffect(() => {
    const handleRefresh = () => {
      if (pathname === '/ai-assistant') {
        loadConversations();
      }
    };
    window.addEventListener('ai-chat:refresh-conversations', handleRefresh);
    return () => window.removeEventListener('ai-chat:refresh-conversations', handleRefresh);
  }, [pathname, loadConversations]);

  // Visibility helpers (literal class strings so Tailwind can see them).
  // Labels show below lg only while the drawer is open; at lg they follow isCollapsed.
  const showBlock = `${isDrawerOpen ? 'block' : 'hidden'} ${isCollapsed ? 'lg:hidden' : 'lg:block'}`;
  const showFlex = `${isDrawerOpen ? 'flex' : 'hidden'} ${isCollapsed ? 'lg:hidden' : 'lg:flex'}`;
  const showWhenRail = `${isDrawerOpen ? 'hidden' : 'block'} ${isCollapsed ? 'lg:block' : 'lg:hidden'}`;
  const centerWhenRail = `${isDrawerOpen ? '' : 'md:justify-center'} ${isCollapsed ? 'lg:justify-center' : 'lg:justify-start'}`;

  const closeDrawer = () => setIsDrawerOpen(false);

  const toggle = () => {
    if (window.matchMedia('(min-width: 1024px)').matches) setIsCollapsed(!isCollapsed);
    else setIsDrawerOpen(!isDrawerOpen);
  };

  return (
    <>
      {/* Backdrop behind the drawer on phones/tablets */}
      {isDrawerOpen && (
        <div className='fixed inset-0 z-35 bg-black/50 lg:hidden' onClick={closeDrawer} aria-hidden='true' />
      )}

      <aside
        className={`fixed left-0 top-0 h-dvh flex flex-col bg-chrome transition-[width,transform,visibility] duration-300 ease-in-out z-40
          ${isDrawerOpen ? 'w-64 lg:w-56 translate-x-0 shadow-2xl lg:shadow-none' : 'w-64 md:w-20 -translate-x-full invisible md:translate-x-0 md:visible'}
          ${isCollapsed ? 'lg:w-20' : 'lg:w-56'} lg:translate-x-0 lg:visible`}
        aria-label='Main navigation'
      >
        {/* Logo */}
        <div className={`flex items-center gap-3 h-16 md:h-20 shrink-0 px-6 ${
          isDrawerOpen ? '' : 'md:px-0 md:justify-center'
        } ${isCollapsed ? 'lg:px-0 lg:justify-center' : 'lg:px-6 lg:justify-start'}`}>
          <span translate='no' className={`notranslate text-xl font-extrabold tracking-tight ${showWhenRail}`} aria-hidden='true'>Q<span className='text-brand'>F</span></span>
          <span translate='no' className={`notranslate text-2xl font-extrabold tracking-tight ${showBlock}`}>Query<span className='text-brand'>Fi</span></span>
          {isDrawerOpen && (
            <button
              onClick={closeDrawer}
              className='ml-auto md:hidden size-9 flex items-center justify-center rounded-lg text-ink-muted hover:bg-control hover:text-ink cursor-pointer'
              aria-label='Close menu'
            >
              <X size={20} />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex flex-col flex-1 min-h-0 pt-3">
          <div className="space-y-1 px-3">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={closeDrawer}
                  className={`group relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? 'bg-control text-ink'
                      : 'text-ink-2 hover:bg-control hover:text-ink'
                  } ${centerWhenRail}`}
                  title={item.name}
                  aria-label={item.name}
                  aria-current={active ? 'page' : undefined}
                >
                  {active && <span className='absolute left-0 top-3 bottom-3 w-0.5 rounded-full bg-ink' />}
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-lg transition-[color,background-color,scale] group-hover:scale-105 motion-reduce:group-hover:scale-100 ${
                      active
                        ? 'bg-brand hatch text-on-brand'
                        : 'bg-control text-ink-2 group-hover:bg-brand/20 group-hover:text-brand-ink'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className={`whitespace-nowrap translated:whitespace-normal translated:leading-snug min-w-0 ${showBlock}`}>{item.name}</span>
                </Link>
              );
            })}
          </div>

          {pathname === '/ai-assistant' && (
            <div className={`${showFlex} flex-col flex-1 min-h-0 mt-6 px-3`}>
              <ChatHistory
                conversations={conversations}
                currentConversationId={currentConversationId}
                onSelectConversation={(conversationId) => {
                  setCurrentConversationId(conversationId);
                  closeDrawer();
                  window.dispatchEvent(new CustomEvent('ai-chat:select-conversation', { detail: { conversationId } }));
                }}
                onNewChat={() => {
                  setCurrentConversationId(null);
                  closeDrawer();
                  window.dispatchEvent(new CustomEvent('ai-chat:new-conversation'));
                }}
                onDeleteConversation={(conversationId) => {
                  deleteConversation(conversationId);
                }}
                isLoading={loadingConversations}
              />
            </div>
          )}
        </nav>

        {/* Assistant card: not on the assistant page (chat history sits there) or short screens */}
        {!promoHidden && pathname !== '/ai-assistant' && (
          <div className='px-3 [@media(max-height:680px)]:hidden'>
            <div className={`relative rounded-xl border border-line p-3 ${showBlock}`}>
              <span className='size-8 rounded-full bg-action text-on-action flex items-center justify-center'>
                <Sparkles size={16} />
              </span>
              <button
                onClick={() => setPromoHidden(true)}
                className='absolute right-2 top-2 size-7 flex items-center justify-center rounded-md border border-line text-ink-2 hover:bg-control cursor-pointer'
                aria-label='Dismiss'
              >
                <X size={14} />
              </button>
              <p className='mt-3 font-semibold'>Ask about your money</p>
              <p className='mt-1 text-xs text-ink-muted leading-relaxed'>Plain questions, answers from your own transactions.</p>
              <Link
                href='/ai-assistant'
                onClick={closeDrawer}
                className='mt-3 flex h-9 items-center justify-center rounded-lg bg-action hover:bg-action-hover text-on-action text-sm font-medium transition-colors'
              >
                Open assistant
              </Link>
            </div>
          </div>
        )}

        {/* Collapse / expand (tablet and desktop) */}
        <button
          onClick={toggle}
          className={`hidden md:flex shrink-0 items-center gap-3 mx-3 my-3 px-4 py-2.5 rounded-lg text-sm font-medium text-ink-2 hover:bg-control hover:text-ink transition-colors cursor-pointer ${centerWhenRail}`}
          aria-label='Toggle sidebar'
        >
          <ChevronsLeft size={18} className={showBlock} />
          <ChevronsRight size={18} className={showWhenRail} />
          <span className={`whitespace-nowrap translated:whitespace-normal translated:leading-snug text-left min-w-0 ${showBlock}`}>Collapse sidebar</span>
        </button>
      </aside>
    </>
  );
};

export default Sidebar;
