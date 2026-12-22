import React from "react"
import Link from "next/link"
import s from "./auth.module.css"
import LanguageSelect from "@/components/LanguageSelect"

const FEATURES = ["Ask in plain words", "Budgets & goals", "Fraud alerts", "Voice in 6 languages"]

const AuthLayout = ({ children }: {children: React.ReactNode}) => {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-chrome text-ink">
        {/* Animated gradient band */}
        <div className={s.band} aria-hidden="true">
            <span className={`${s.blob} ${s.b1}`} />
            <span className={`${s.blob} ${s.b2}`} />
            <span className={`${s.blob} ${s.b3}`} />
            <span className={`${s.blob} ${s.b4}`} />
            <span className={`${s.blob} ${s.b5}`} />
        </div>
        <div className={s.guides} aria-hidden="true" />

        <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 sm:px-8">
            <header className="flex h-16 sm:h-20 items-center justify-between gap-3">
                <Link href="/" translate="no" className="notranslate text-2xl font-extrabold tracking-tight text-white drop-shadow-sm">QueryFi</Link>
                <LanguageSelect />
            </header>

            <div className="flex-1 grid items-center gap-10 py-6 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:py-10">
                <section className={s.rise}>
                    <p className="inline-flex items-center gap-2 rounded-full bg-white/25 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm ring-1 ring-white/40">
                        <span className="size-1.5 rounded-full bg-white" />
                        Your money, answered
                    </p>
                    <h2 className={`${s.headline} mt-5 text-5xl sm:text-6xl lg:text-7xl font-extrabold tracking-tighter leading-[1.02] translated:leading-[1.25] translated:tracking-normal max-w-xl`}>
                        Ask your money a question.
                    </h2>
                    <p className="mt-6 max-w-md text-base sm:text-lg text-ink-2 max-lg:hidden">
                        See where it goes, set budgets, catch unusual payments, and get answers from your own transactions.
                    </p>
                    <ul className="mt-8 flex flex-wrap gap-2 max-lg:hidden">
                        {FEATURES.map(f => (
                            <li key={f} className="rounded-full border border-line bg-panel/70 px-3 py-1.5 text-xs font-medium text-ink-2 backdrop-blur-sm">{f}</li>
                        ))}
                    </ul>
                </section>

                <section className={`${s.rise2} ${s.card} w-full max-w-md justify-self-center lg:justify-self-end rounded-2xl bg-panel p-7 sm:p-10`}>
                    {children}
                </section>
            </div>
        </div>
    </main>
  )
}

export default AuthLayout
