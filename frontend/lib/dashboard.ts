export const fmt = (n: number) =>
  `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const fmtCompact = (n: number) =>
  `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`

// Short axis labels: "₹950", "₹20K", "₹1.5L"
export const fmtAxis = (n: number) => {
  const abs = Math.abs(n)
  const short = (v: number) => String(Number(v.toFixed(1)))
  const text = abs >= 1e7 ? `${short(abs / 1e7)}Cr` : abs >= 1e5 ? `${short(abs / 1e5)}L` : abs >= 1e3 ? `${short(abs / 1e3)}K` : short(abs)
  return `${n < 0 ? '-' : ''}₹${text}`
}

// "14 Mar"
export const fmtDayMonth = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })

// "01 Mar, 2024"
export const fmtFullDate = (d: Date | string) => {
  const date = new Date(d)
  return `${fmtDayMonth(date)}, ${date.getFullYear()}`
}

export type RangeKey = '7d' | 'month' | '30d' | '3m' | '6m' | 'all'

export const RANGES: { key: RangeKey; label: string }[] = [
  { key: '7d', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: '30d', label: 'Last 30 days' },
  { key: '3m', label: 'Last 3 months' },
  { key: '6m', label: 'Last 6 months' },
  { key: 'all', label: 'All time' },
]

// Start of the selected range, or null for "all time".
export const rangeStart = (key: RangeKey, now = new Date()): Date | null => {
  switch (key) {
    // Today and the six calendar days before it
    case '7d':    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
    case 'month': return new Date(now.getFullYear(), now.getMonth(), 1)
    case '30d':   return new Date(now.getTime() - 30 * 86_400_000)
    case '3m':    return new Date(now.getFullYear(), now.getMonth() - 3, now.getDate())
    case '6m':    return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate())
    case 'all':   return null
  }
}

export const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

export const totals = (list: { type: string; amount: number }[]) => {
  let income = 0
  let spending = 0
  for (const t of list) {
    if (t.type === 'credit') income += t.amount
    else if (t.type === 'debit') spending += t.amount
  }
  return { income, spending }
}

// Spend per category, largest first. Missing categories show as "Uncategorized". "Other" is
// reserved for the folded rest of a chart, so a stored category literally named "Other"
// (e.g. older Plaid imports) is returned separately.
export const spendByCategory = (list: { type: string; amount: number; category?: string | null }[]) => {
  const byName: Record<string, number> = {}
  let storedOther = 0
  list.filter(t => t.type === 'debit').forEach(t => {
    const name = t.category?.trim() || 'Uncategorized'
    if (name.toLowerCase() === 'other') storedOther += t.amount
    else byName[name] = (byName[name] || 0) + t.amount
  })
  return { sorted: Object.entries(byName).sort((a, b) => b[1] - a[1]), storedOther }
}

// Filter transactions (newest first, as the backend returns them) to a range.
// `previous` holds the totals of the equal-length window just before it, for % change. It is
// null when the loaded transactions don't reach back that far, so a partial window is never compared.
export const applyRange = <T extends { timestamp: string; type: string; amount: number }>(txList: T[], range: RangeKey) => {
  const now = new Date()
  const start = rangeStart(range, now)
  const filtered = start ? txList.filter(t => new Date(t.timestamp) >= start) : txList

  let rangeLabel = 'No transactions yet'
  if (start) {
    rangeLabel = `${fmtFullDate(start)} - ${fmtFullDate(now)}`
  } else if (txList.length) {
    rangeLabel = `${fmtFullDate(txList[txList.length - 1].timestamp)} - ${fmtFullDate(txList[0].timestamp)}`
  }

  let previous: { income: number; spending: number } | null = null
  const oldest = txList.length ? new Date(txList[txList.length - 1].timestamp) : null
  if (start && oldest) {
    const prevStart = new Date(start.getTime() - (now.getTime() - start.getTime()))
    if (oldest <= prevStart) {
      previous = totals(txList.filter(t => { const d = new Date(t.timestamp); return d >= prevStart && d < start }))
    }
  }

  // Days covered, for daily averages
  const DAY = 86_400_000
  const days = start
    ? Math.max(1, Math.ceil((now.getTime() - start.getTime()) / DAY))
    : oldest
      ? Math.round((dayStart(new Date(txList[0].timestamp)).getTime() - dayStart(oldest).getTime()) / DAY) + 1
      : 0

  return { filtered, rangeLabel, previous, days }
}

export const initials =(name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

const AVATAR_COLORS = ['#f5a04a', '#f2dc2e', '#84c441', '#cfe58a', '#ffd39b', '#a9d6b8', '#d4d4cf']

export const avatarColor = (name: string) => {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}
