'use client'

import { useSyncExternalStore } from 'react'

/**
 * Page translation through the Google Translate website element.
 * components/GoogleTranslate.tsx loads the script once (mounted in app/Provider.tsx) and keeps
 * Google's own combo box hidden; components/LanguageSelect.tsx drives it through setPageLanguage.
 * Google stores the choice in the `googtrans` cookie and re-applies it on every page load.
 */

export type PageLanguage = 'en' | 'hi' | 'ta' | 'te' | 'kn' | 'ml'

// Same six languages as the voice chat (lib/voice.ts VOICE_LANGUAGES)
export const PAGE_LANGUAGES: { code: PageLanguage; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ta', label: 'தமிழ்' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'മലയാളം' },
]

export const SOURCE_LANGUAGE: PageLanguage = 'en'

const isPageLanguage = (v: unknown): v is PageLanguage => PAGE_LANGUAGES.some(l => l.code === v)

// Google marks <html> with translated-ltr / translated-rtl and sets its lang while a translation is on
const readLanguage = (): PageLanguage => {
  const html = document.documentElement
  if (html.classList.contains('translated-ltr') || html.classList.contains('translated-rtl')) {
    const lang = html.lang.slice(0, 2)
    if (isPageLanguage(lang)) return lang
  }
  // Before the script has applied the saved choice, go by its cookie (googtrans=/en/hi)
  const saved = document.cookie.match(/(?:^|;\s*)googtrans=\/[^/]*\/([^;]+)/)?.[1]?.slice(0, 2)
  return isPageLanguage(saved) ? saved : SOURCE_LANGUAGE
}

const subscribe = (onChange: () => void) => {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'lang'] })
  return () => observer.disconnect()
}

export const usePageLanguage = () => useSyncExternalStore(subscribe, readLanguage, () => SOURCE_LANGUAGE)

const combo = () => document.querySelector<HTMLSelectElement>('#google_translate_element select.goog-te-combo')

const clearCookie = () => {
  const expired = 'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  document.cookie = expired
  // Google also writes it on the parent domain
  document.cookie = `${expired}; domain=${location.hostname}`
  document.cookie = `${expired}; domain=.${location.hostname}`
}

// Back to the original text: press "Show original" in Google's bar, or drop the cookie and reload
const restoreOriginal = () => {
  const frames = document.querySelectorAll<HTMLIFrameElement>('body > .skiptranslate > iframe')
  for (const frame of frames) {
    try {
      const button = frame.contentDocument?.querySelector<HTMLElement>('[id$=".restore"]')
      if (button) {
        button.click()
        clearCookie()
        return
      }
    } catch {
      // frame not readable: fall through to the reload
    }
  }
  clearCookie()
  location.reload()
}

const fire = (select: HTMLSelectElement, code: PageLanguage) => {
  select.value = code
  select.dispatchEvent(new Event('change'))
}

/** Returns false when the Google script has not loaded (offline or blocked). */
export const setPageLanguage = (code: PageLanguage): boolean => {
  if (code === SOURCE_LANGUAGE) {
    restoreOriginal()
    return true
  }
  const select = combo()
  if (!select) return false
  fire(select, code)
  // The widget sometimes ignores the first change after load: send it once more if nothing happened
  setTimeout(() => {
    if (readLanguage() !== code) fire(select, code)
  }, 600)
  return true
}
