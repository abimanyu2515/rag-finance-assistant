'use client'
import Sidebar from "@/components/Sidebar"
import React from "react"
import { SidebarProvider } from "@/contexts/SidebarContext"

const RootLayout = ({ children }: { children: React.ReactNode }) => {
  return (
    <SidebarProvider>
      <div className="flex">
          <Sidebar />
          {/* min-w-0: a long word or a chart must not widen the page past the screen (translated text) */}
          <main className="flex-1 min-w-0">
              {children}
          </main>
      </div>
    </SidebarProvider>
  )
}

export default RootLayout