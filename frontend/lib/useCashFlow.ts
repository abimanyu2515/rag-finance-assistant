'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import type { ForecastResponse, ScenarioInput, SimulateResponse } from '@/types/cashflow'

/** An API error with the field the server named, when it named one. */
export class CashFlowError extends Error {
  constructor(message: string, public field?: string) {
    super(message)
  }
}

/**
 * The cash flow forecast and its changes (backend routes/cashflowRoutes.js).
 * Every figure comes from the server; each change refetches the forecast.
 * Scenarios are not stored anywhere: `simulate` only returns them.
 */
export const useCashFlow = () => {
  const { data: session } = useSession()
  const accessToken = (session as { accessToken?: string } | null)?.accessToken
  const [forecast, setForecast] = useState<ForecastResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latestRequest = useRef(0)

  const api = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const r = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/cashflow${path}`, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      })
      const data = r.status === 204 ? {} : await r.json().catch(() => ({}))
      if (!r.ok) throw new CashFlowError(data.error ?? `Request failed (${r.status})`, data.field)
      return data as T
    },
    [accessToken]
  )

  const refetch = useCallback(async () => {
    if (!accessToken) return
    const request = ++latestRequest.current
    try {
      const data = await api<ForecastResponse>('/forecast')
      if (request !== latestRequest.current) return
      setForecast(data)
      setError(null)
    } catch (e) {
      if (request === latestRequest.current) setError(e instanceof Error ? e.message : String(e))
    }
  }, [accessToken, api])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; state is set after the await
    refetch()
  }, [refetch])

  const run = useCallback(
    async (path: string, init: RequestInit) => {
      await api(path, init)
      await refetch()
    },
    [api, refetch]
  )

  return {
    forecast,
    error,
    refetch,
    saveBalance: (amount: number) => run('/balance', { method: 'PUT', body: JSON.stringify({ amount }) }),
    ignore: (seriesKey: string, label: string) =>
      run('/ignores', { method: 'POST', body: JSON.stringify({ seriesKey, label }) }),
    restore: (seriesKey: string) => run(`/ignores/${encodeURIComponent(seriesKey)}`, { method: 'DELETE' }),
    simulate: useCallback(
      (scenarios: ScenarioInput[]) =>
        api<SimulateResponse>('/simulate', { method: 'POST', body: JSON.stringify({ scenarios }) }),
      [api]
    ),
  }
}
