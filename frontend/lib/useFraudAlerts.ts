'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import type { AlertStatus, FraudAlertsResponse } from '@/types/fraud'
import type { FraudReview } from '@/types/transaction'

// Fraud alerts with one status, plus the actions on them (backend routes/fraudRoutes.js)
export const useFraudAlerts = (status: AlertStatus) => {
  const { data: session } = useSession()
  const accessToken = (session as { accessToken?: string } | null)?.accessToken
  const [loaded, setLoaded] = useState<{ status: AlertStatus; data: FraudAlertsResponse } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latestRequest = useRef(0)

  const api = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const r = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/fraud${path}`, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`)
      return data as T
    },
    [accessToken]
  )

  const refetch = useCallback(async () => {
    if (!accessToken) return
    const request = ++latestRequest.current
    try {
      const data = await api<FraudAlertsResponse>(`/alerts?status=${status}`)
      if (request !== latestRequest.current) return // a newer request (e.g. another tab) won
      setLoaded({ status, data })
      setError(null)
    } catch (e) {
      if (request === latestRequest.current) setError(e instanceof Error ? e.message : String(e))
    }
  }, [accessToken, api, status])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; state is set after the await
    refetch()
  }, [refetch])

  const review = useCallback(
    (id: string, verdict: FraudReview | null) =>
      api(`/alerts/${id}`, { method: 'PATCH', body: JSON.stringify({ review: verdict }) }),
    [api]
  )
  const rescan = useCallback(() => api<{ open: number }>('/rescan', { method: 'POST' }), [api])

  return {
    // Counts stay visible while another tab loads; alerts only ever belong to `status`
    summary: loaded?.data ?? null,
    alerts: loaded?.status === status ? loaded.data.alerts : null,
    error,
    refetch,
    review,
    rescan,
  }
}
