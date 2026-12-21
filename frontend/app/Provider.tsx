'use client'

import { SessionProvider } from "next-auth/react";
import React from "react";
import { ConfirmProvider } from "@/components/ConfirmDialog";
import { Toaster } from "@/components/ui/sonner";
import GoogleTranslate from "@/components/GoogleTranslate";

export function Provider({ children }: { children: React.ReactNode }) {
    return (
        <SessionProvider>
            <ConfirmProvider>
                {children}
                <Toaster />
                <GoogleTranslate />
            </ConfirmProvider>
        </SessionProvider>
    )
}
