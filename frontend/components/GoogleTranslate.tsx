'use client'

import Script from 'next/script'
import { PAGE_LANGUAGES, SOURCE_LANGUAGE } from '@/lib/translate'

/**
 * Loads the Google Translate website element once for the whole app (mounted in app/Provider.tsx).
 * Google's own combo box stays hidden here; components/LanguageSelect.tsx is the visible control.
 * The bar Google adds to the top of the page while translating is hidden in app/globals.css.
 */

type TranslateElementCtor = new (options: Record<string, unknown>, elementId: string) => unknown

declare global {
  interface Window {
    googleTranslateElementInit?: () => void
    google?: { translate?: { TranslateElement?: TranslateElementCtor } }
  }
}

const ELEMENT_ID = 'google_translate_element'

if (typeof window !== 'undefined') {
  window.googleTranslateElementInit = () => {
    const TranslateElement = window.google?.translate?.TranslateElement
    if (!TranslateElement || !document.getElementById(ELEMENT_ID)) return
    new TranslateElement(
      {
        pageLanguage: SOURCE_LANGUAGE,
        includedLanguages: PAGE_LANGUAGES.map(l => l.code).join(','),
        autoDisplay: false,
      },
      ELEMENT_ID,
    )
  }
  patchDomForTranslation()
}

/**
 * Google replaces translated text nodes with its own <font> elements, so React later tries to
 * remove or insert next to nodes that are no longer where it left them and throws
 * ("Failed to execute 'removeChild' on 'Node'"). Skip those calls instead of crashing the page.
 * Workaround from facebook/react#11538.
 */
function patchDomForTranslation() {
  const proto = Node.prototype as Node & { __translatePatched?: boolean }
  if (proto.__translatePatched) return
  proto.__translatePatched = true

  const removeChild = proto.removeChild
  proto.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) return child
    return removeChild.call(this, child) as T
  }

  const insertBefore = proto.insertBefore
  proto.insertBefore = function <T extends Node>(this: Node, node: T, ref: Node | null): T {
    if (ref && ref.parentNode !== this) return node
    return insertBefore.call(this, node, ref) as T
  }
}

const GoogleTranslate = () => {
  return (
    <>
      <div id={ELEMENT_ID} className='sr-only' aria-hidden='true' />
      <Script
        id='google-translate'
        src='https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit'
        strategy='afterInteractive'
      />
    </>
  )
}

export default GoogleTranslate
