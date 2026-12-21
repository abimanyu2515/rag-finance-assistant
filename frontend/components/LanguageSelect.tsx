'use client'

import { ChevronDown, Languages } from 'lucide-react'
import { toast } from 'sonner'
import { PAGE_LANGUAGES, setPageLanguage, usePageLanguage, type PageLanguage } from '@/lib/translate'

/** Page language picker; drives the hidden Google Translate element (components/GoogleTranslate.tsx). */
const LanguageSelect = ({ className = '' }: { className?: string }) => {
  const language = usePageLanguage()

  const change = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!setPageLanguage(e.target.value as PageLanguage)) {
      toast.error('Translation is not available right now. Check your connection and try again.')
    }
  }

  return (
    // notranslate: keep the language names in their own script
    <label
      translate='no'
      className={`notranslate group relative h-10 shrink-0 flex items-center rounded-lg bg-panel hover:bg-control-hover text-ink border border-transparent focus-within:border-line-strong transition-colors cursor-pointer ${className}`}
      title='Translate page'
    >
      <span className='sr-only'>Page language</span>
      <Languages size={18} className='pointer-events-none absolute left-3 max-sm:hidden' aria-hidden='true' />
      <select
        value={language}
        onChange={change}
        className='h-full appearance-none bg-transparent pl-3 sm:pl-9 pr-8 text-sm font-medium outline-none cursor-pointer [&>option]:bg-panel [&>option]:text-ink'
      >
        {PAGE_LANGUAGES.map(l => (
          <option key={l.code} value={l.code}>{l.label}</option>
        ))}
      </select>
      <ChevronDown size={16} className='pointer-events-none absolute right-2.5 text-ink-muted group-hover:text-ink transition-colors' aria-hidden='true' />
    </label>
  )
}

export default LanguageSelect
