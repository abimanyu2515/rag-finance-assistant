'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import type { BudgetsResponse, Goal } from '@/types/budget'

export type GoalInput = { name?: string; targetAmount?: number; deadline?: string }

/**
 * This month's budgets and every goal, plus the changes on them (backend
 * routes/budgetRoutes.js). The server validates every change the same way as
 * an approved chat card; its error message is thrown as is.
 */
export const useBudgets = () => {
  const { data: session } = useSession()
  const accessToken = (session as { accessToken?: string } | null)?.accessToken
  const [budgets, setBudgets] = useState<BudgetsResponse | null>(null)
  const [goals, setGoals] = useState<Goal[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latestRequest = useRef(0)

  const api = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const r = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api${path}`, {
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
      const [b, g] = await Promise.all([
        api<BudgetsResponse>('/budgets'),
        api<{ goals: Goal[] }>('/goals'),
      ])
      if (request !== latestRequest.current) return
      setBudgets(b)
      setGoals(g.goals)
      setError(null)
    } catch (e) {
      if (request === latestRequest.current) setError(e instanceof Error ? e.message : String(e))
    }
  }, [accessToken, api])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; state is set after the await
    refetch()
  }, [refetch])

  // Each change refetches, so every figure comes from the server
  const run = useCallback(
    async (path: string, init: RequestInit) => {
      await api(path, init)
      await refetch()
    },
    [api, refetch]
  )

  return {
    budgets,
    goals,
    error,
    refetch,
    saveBudget: (category: string | null, amount: number) =>
      run('/budgets', { method: 'PUT', body: JSON.stringify({ category, amount }) }),
    deleteBudget: (id: string) => run(`/budgets/${id}`, { method: 'DELETE' }),
    createGoal: (goal: Required<GoalInput>) => run('/goals', { method: 'POST', body: JSON.stringify(goal) }),
    updateGoal: (id: string, changes: GoalInput) => run(`/goals/${id}`, { method: 'PATCH', body: JSON.stringify(changes) }),
    deleteGoal: (id: string) => run(`/goals/${id}`, { method: 'DELETE' }),
    // Negative withdraws
    addMoney: (id: string, amount: number) =>
      run(`/goals/${id}/contributions`, { method: 'POST', body: JSON.stringify({ amount }) }),
  }
}
