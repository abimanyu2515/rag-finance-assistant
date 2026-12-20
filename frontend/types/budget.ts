// Budgets & Goals (backend routes/budgetRoutes.js, figures from services/actions/status.js)

export type BudgetState = 'under' | 'near' | 'over';

export interface Budget {
    _id: string;
    /** null = overall spending (all debits) */
    category: string | null;
    /** "Overall spending" for the overall budget */
    label: string;
    amount: number;
    /** Debits this month (for a category: that category, case insensitive) */
    spent: number;
    /** Negative when over */
    remaining: number;
    /** Not rounded */
    pct: number;
    state: BudgetState;
}

// GET /api/budgets
export interface BudgetsResponse {
    month: string; // "2026-12"
    /** The user's debit categories, the only ones a budget can use */
    categories: string[];
    /** Overall first, then by category name */
    budgets: Budget[];
}

export type GoalState = 'active' | 'reached' | 'missed';

export interface Goal {
    _id: string;
    name: string;
    targetAmount: number;
    saved: number;
    remaining: number;
    deadline: string; // "YYYY-MM-DD", an India calendar day
    monthsLeft: number;
    /** Whole rupees; null once reached or missed */
    neededPerMonth: number | null;
    state: GoalState;
}

export const MAX_GOALS = 20;
