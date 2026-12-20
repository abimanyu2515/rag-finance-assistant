import BlockArt from "@/components/BlockArt"
import React from "react"

const AuthLayout = ({ children }: {children: React.ReactNode}) => {
  return (
    <main className="min-h-dvh bg-surface text-ink p-4 grid max-lg:grid-rows-[auto_1fr] lg:grid-cols-2 gap-4">
        <section className="relative overflow-hidden rounded-2xl bg-brand text-on-brand p-6 sm:p-10 flex flex-col justify-between gap-6">
            <span className="absolute -right-32 -top-40 size-112 rounded-full bg-white/10" aria-hidden="true" />
            <span className="absolute inset-0 hatch opacity-40" aria-hidden="true" />
            <p className="relative text-2xl font-extrabold tracking-tight">QueryFi</p>
            <div className="relative">
                <p className="text-2xl sm:text-4xl lg:text-5xl font-semibold tracking-tight leading-tight max-w-lg">Ask your money a question.</p>
                <p className="mt-3 text-sm sm:text-base max-w-md">See where it goes, set budgets, catch unusual payments, and get answers from your own transactions.</p>
            </div>
        </section>

        <section className="relative overflow-hidden rounded-2xl bg-panel flex items-center justify-center px-6 py-10">
            <div className="w-full max-w-sm">{children}</div>
            <BlockArt className="absolute right-5 bottom-5 w-24 max-lg:hidden" />
        </section>
    </main>
  )
}

export default AuthLayout
