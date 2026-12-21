// Cash flow forecast and "Can I afford this?" (backend routes/cashflowRoutes.js, spec 0002)

export type Verdict = 'green' | 'amber' | 'red'

export type SavedBalance = { amount: number; asOf: string | null; current: number }

export type RecurringSeries = {
  key: string
  label: string
  type: 'credit' | 'debit'
  cadence: 'weekly' | 'monthly'
  kind: 'fixed' | 'variable'
  amount: number
  occurrences: number
  transactionCount: number
  firstDate: string
  lastDate: string
  nextDate: string | null
  dueDate: string | null
  late: boolean
  reason: string
  ignored: boolean
}

export type IgnoredSeries = { seriesKey: string; label: string }

export type DailyPoint = { date: string; actual?: number; expected?: number; low?: number; high?: number }
export type MonthPoint = { month: string; expected: number; low: number; high: number }
export type Lowest = { date: string; balance: number; lowBand: number }

export type UpcomingItem = {
  date: string
  due: string
  late: boolean
  key: string
  label: string
  type: 'credit' | 'debit'
  amount: number
}

export type ForecastOk = {
  status: 'ok'
  today: string
  balance: SavedBalance
  historyDays: number
  recurring: RecurringSeries[]
  ignored: IgnoredSeries[]
  monthEnd: { date: string; expected: number; low: number; high: number }
  daily: DailyPoint[]
  monthly: MonthPoint[]
  buffer: number
  monthlyIncome: number | null
  verdict: Verdict
  lowest: Lowest
  upcoming: UpcomingItem[]
  spending: { from: string; to: string; weekday: number; weekend: number }
}

export type ForecastResponse =
  | ForecastOk
  | { status: 'no_balance'; today: string; balance: null }
  | { status: 'not_enough_history'; today: string; balance: SavedBalance; historyDays: number; minHistoryDays: number }

export const TENURES = [3, 6, 9, 12, 18, 24] as const
export const MAX_SCENARIOS = 3
export const MAX_AMOUNT = 10_000_000
export const EMI_INCOME_WARN = 40

export type ScenarioInput = {
  label?: string
  price: number
  mode: 'one_time' | 'emi'
  tenureMonths?: number
  annualRate?: number
  downPayment?: number
  processingFee?: number
}

export type ScenarioResult = {
  label: string | null
  price: number
  mode: 'one_time' | 'emi'
  tenureMonths?: number
  annualRate?: number
  downPayment?: number
  processingFee?: number
  principal?: number
  emi?: number
  totalInterest?: number
  totalCost: number
  horizonEnd: string
  verdict: Verdict
  lowest: Lowest
  emiToIncome: number | null
  monthly: MonthPoint[]
  daily: { date: string; expected: number }[]
}

export type SimulateResponse = {
  baseline: { verdict: Verdict; lowest: Lowest }
  buffer: number
  monthlyIncome: number | null
  scenarios: ScenarioResult[]
}

/** A scenario on screen: what was asked and what came back. */
export type Scenario = { id: number; input: ScenarioInput; result: ScenarioResult }
