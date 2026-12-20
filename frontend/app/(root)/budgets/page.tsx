'use client'

import { useState } from 'react'
import Link from 'next/link'
import { MessageSquare, PiggyBank, Plus, Target, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import PageShell from '@/components/PageShell'
import DashboardCard from '@/components/dashboard/DashboardCard'
import BudgetCard from '@/components/budgets/BudgetCard'
import BudgetForm from '@/components/budgets/BudgetForm'
import GoalCard from '@/components/budgets/GoalCard'
import GoalForm from '@/components/budgets/GoalForm'
import { errorText } from '@/components/budgets/fields'
import { useConfirm } from '@/components/ConfirmDialog'
import { fmt, fmtCompact } from '@/lib/dashboard'
import { useBudgets } from '@/lib/useBudgets'
import { MAX_GOALS, type Budget, type Goal } from '@/types/budget'

const fmtMonth = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

const addButton =
  'shrink-0 flex items-center gap-1.5 bg-action hover:bg-action-hover text-on-action text-xs rounded-md px-3 py-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default'

const Stat = ({ icon, label, value, detail }: { icon: React.ReactNode; label: string; value: string; detail: string }) => (
  <div className='bg-panel border border-line-soft rounded-xl p-4 sm:p-5 flex items-start gap-3 min-w-0'>
    <span className='size-10 shrink-0 rounded-xl bg-control flex items-center justify-center text-brand-ink'>{icon}</span>
    <div className='min-w-0'>
      <p className='text-xs text-ink-muted font-medium'>{label}</p>
      <p className='text-xl font-semibold mt-0.5 truncate'>{value}</p>
      <p className='text-xs text-ink-muted mt-0.5'>{detail}</p>
    </div>
  </div>
)

const Empty = ({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) => (
  <div className='py-10 flex flex-col items-center text-center'>
    <span className='size-12 rounded-full bg-control flex items-center justify-center text-ink-muted'>{icon}</span>
    <p className='mt-3 font-medium'>{title}</p>
    <div className='mt-1 text-sm text-ink-muted max-w-sm'>{children}</div>
  </div>
)

const Loading = ({ rows }: { rows: number }) => (
  <div className='space-y-3 mt-6' aria-busy='true' aria-label='Loading'>
    {Array.from({ length: rows }, (_, i) => <div key={i} className='h-28 rounded-xl bg-control animate-pulse' />)}
  </div>
)

const AskTheAssistant = ({ example }: { example: string }) => (
  <p className='mt-3'>
    Or ask the <Link href='/ai-assistant' className='text-brand-ink hover:underline'>assistant</Link>: “{example}”
  </p>
)

const BudgetsPage = () => {
  const { budgets, goals, error, refetch, saveBudget, deleteBudget, createGoal, updateGoal, deleteGoal, addMoney } = useBudgets()
  const confirm = useConfirm()
  const [addingBudget, setAddingBudget] = useState(false)
  const [addingGoal, setAddingGoal] = useState(false)

  const list = budgets?.budgets ?? []
  const hasOverall = list.some(b => b.category == null)
  const freeCategories = (budgets?.categories ?? []).filter(c => !list.some(b => b.category?.toLowerCase() === c.toLowerCase()))
  const canAddBudget = !hasOverall || freeCategories.length > 0

  // Summary figures, all from the server's numbers
  const warned = list.filter(b => b.state !== 'under').length
  const activeGoals = (goals ?? []).filter(g => g.state === 'active')
  const saved = (goals ?? []).reduce((s, g) => s + g.saved, 0)
  const target = (goals ?? []).reduce((s, g) => s + g.targetAmount, 0)
  const perMonth = activeGoals.reduce((s, g) => s + (g.neededPerMonth ?? 0), 0)

  const removeBudget = async (budget: Budget) => {
    const ok = await confirm({
      title: `Delete the ${budget.label} budget?`,
      description: 'Your transactions stay as they are. Only the budget goes.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    try {
      await deleteBudget(budget._id)
      toast.success('Budget deleted')
    } catch (e) {
      toast.error('Couldn’t delete the budget', { description: errorText(e) })
    }
  }

  const removeGoal = async (goal: Goal) => {
    const ok = await confirm({
      title: `Delete the ${goal.name} goal?`,
      description: goal.saved > 0
        ? `Its record of ${fmt(goal.saved)} saved is deleted too. Your bank balance doesn’t change.`
        : 'This can’t be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    try {
      await deleteGoal(goal._id)
      toast.success('Goal deleted')
    } catch (e) {
      toast.error('Couldn’t delete the goal', { description: errorText(e) })
    }
  }

  if (error && !budgets) {
    return (
      <PageShell title='Budgets & Goals'>
        <div className='bg-panel border border-line-soft rounded-xl py-12 text-center text-sm text-ink-muted'>
          <p className='text-neg'>Couldn’t load your budgets and goals: {error}</p>
          <button onClick={refetch} className='mt-3 bg-control hover:bg-control-hover text-ink-2 rounded-md px-3 py-1.5 cursor-pointer'>
            Try again
          </button>
        </div>
      </PageShell>
    )
  }

  return (
    <PageShell title='Budgets & Goals'>
      <div className='flex flex-wrap items-center justify-between gap-4 mb-6'>
        <p className='text-sm text-ink-muted max-w-xl'>
          Set a monthly limit for your spending and save toward the things you want. Spending is counted from your transactions, India time.
        </p>
        <Link
          href='/ai-assistant'
          className='flex items-center gap-2 bg-panel hover:bg-control-hover text-ink rounded-lg px-4 py-2.5 text-sm transition-colors'
        >
          <MessageSquare size={16} /> Ask the assistant
        </Link>
      </div>

      <div className='grid gap-4 sm:grid-cols-3 mb-6 lg:mb-8'>
        <Stat
          icon={<Wallet size={20} />}
          label={budgets ? `Budgets in ${fmtMonth(budgets.month)}` : 'Budgets this month'}
          value={budgets ? `${list.length} set` : '…'}
          detail={!budgets ? 'Loading' : list.length === 0 ? 'None yet' : warned ? `${warned} near or over the limit` : 'All on track'}
        />
        <Stat
          icon={<PiggyBank size={20} />}
          label='Saved toward goals'
          value={goals ? fmtCompact(saved) : '…'}
          detail={!goals ? 'Loading' : goals.length ? `of ${fmtCompact(target)} across ${goals.length} goal${goals.length === 1 ? '' : 's'}` : 'No goals yet'}
        />
        <Stat
          icon={<Target size={20} />}
          label='Needed each month'
          value={goals ? fmtCompact(perMonth) : '…'}
          detail={!goals ? 'Loading' : activeGoals.length ? `to finish ${activeGoals.length} active goal${activeGoals.length === 1 ? '' : 's'} on time` : 'No active goals'}
        />
      </div>

      <div className='grid gap-6 lg:grid-cols-2 items-start'>
        <DashboardCard
          title='Monthly budgets'
          subtitle={budgets ? `${fmtMonth(budgets.month)} · near at 80%, over at 100%` : 'This month'}
          headerAction={budgets && canAddBudget && !addingBudget && (
            <button onClick={() => setAddingBudget(true)} className={addButton}>
              <Plus size={14} /> Add budget
            </button>
          )}
        >
          {!budgets ? <Loading rows={3} /> : (
            <div className='space-y-3 mt-6'>
              {addingBudget && (
                <BudgetForm
                  categories={freeCategories}
                  allowOverall={!hasOverall}
                  onSubmit={async (category, amount) => {
                    await saveBudget(category, amount)
                    setAddingBudget(false)
                    toast.success('Budget saved')
                  }}
                  onCancel={() => setAddingBudget(false)}
                />
              )}
              {list.length === 0 && !addingBudget ? (
                <Empty icon={<Wallet size={22} />} title='No budgets yet'>
                  {budgets.categories.length
                    ? <p>Add one for overall spending or for a category like {budgets.categories[0]}.</p>
                    : <p>Add some transactions first. A budget uses your spending categories.</p>}
                  <AskTheAssistant example={`Set a ₹5,000 ${(budgets.categories[0] ?? 'food').toLowerCase()} budget`} />
                </Empty>
              ) : list.map(b => (
                <BudgetCard
                  key={b._id}
                  budget={b}
                  onSave={async (amount) => {
                    await saveBudget(b.category, amount)
                    toast.success('Budget updated')
                  }}
                  onDelete={() => removeBudget(b)}
                />
              ))}
            </div>
          )}
        </DashboardCard>

        <DashboardCard
          title='Savings goals'
          subtitle={goals ? `${goals.length} of ${MAX_GOALS}` : 'Your goals'}
          headerAction={goals && goals.length < MAX_GOALS && !addingGoal && (
            <button onClick={() => setAddingGoal(true)} className={addButton}>
              <Plus size={14} /> New goal
            </button>
          )}
        >
          {!goals ? <Loading rows={2} /> : (
            <div className='space-y-3 mt-6'>
              {addingGoal && (
                <GoalForm
                  onSubmit={async (values) => {
                    await createGoal(values)
                    setAddingGoal(false)
                    toast.success('Goal created')
                  }}
                  onCancel={() => setAddingGoal(false)}
                />
              )}
              {goals.length === 0 && !addingGoal ? (
                <Empty icon={<Target size={22} />} title='No goals yet'>
                  <p>Pick something to save for, a target and a deadline. We’ll work out how much to put aside each month.</p>
                  <AskTheAssistant example='Help me save ₹50,000 for a bike by June' />
                </Empty>
              ) : goals.map(g => (
                <GoalCard
                  key={g._id}
                  goal={g}
                  onUpdate={async (changes) => {
                    await updateGoal(g._id, changes)
                    toast.success('Goal updated')
                  }}
                  onAddMoney={async (amount) => {
                    await addMoney(g._id, amount)
                    toast.success(amount > 0 ? `Added ${fmt(amount)}` : `Withdrew ${fmt(-amount)}`)
                  }}
                  onDelete={() => removeGoal(g)}
                />
              ))}
              {goals.length >= MAX_GOALS && (
                <p className='pt-1 text-center text-xs text-ink-subtle'>You’ve reached the limit of {MAX_GOALS} goals. Delete one to add another.</p>
              )}
            </div>
          )}
        </DashboardCard>
      </div>
    </PageShell>
  )
}

export default BudgetsPage
