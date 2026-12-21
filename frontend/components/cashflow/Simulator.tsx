'use client'

import { useState } from 'react'
import { Loader2, Plus } from 'lucide-react'
import { Field, inputClass } from '@/components/budgets/fields'
import { CashFlowError } from '@/lib/useCashFlow'
import { MAX_AMOUNT, TENURES, type ScenarioInput } from '@/types/cashflow'
import { errorText, parseRupees } from './shared'

type Props = {
  disabled: boolean
  disabledReason?: string
  onRun: (input: ScenarioInput) => Promise<void>
}

type Errors = Partial<Record<keyof ScenarioInput | 'form', string>>

const optional = (text: string) => (text.trim() === '' ? undefined : parseRupees(text))

/** Checks the form like the server does (AC-10). */
const validate = (f: {
  label: string; price: string; mode: ScenarioInput['mode']; tenure: string; rate: string; down: string; fee: string
}): { input?: ScenarioInput; errors: Errors } => {
  const errors: Errors = {}
  const price = parseRupees(f.price)
  if (!Number.isFinite(price) || price < 1 || price > MAX_AMOUNT) errors.price = 'Enter a price from ₹1 to ₹1,00,00,000'
  if (f.mode === 'one_time') {
    return Object.keys(errors).length ? { errors } : { errors, input: { label: f.label.trim() || undefined, price, mode: 'one_time' } }
  }
  const tenureMonths = Number(f.tenure)
  if (!f.tenure) errors.tenureMonths = 'Choose how many months'
  const annualRate = optional(f.rate) ?? 0
  if (!Number.isFinite(annualRate) || annualRate < 0 || annualRate > 36) errors.annualRate = 'Between 0 and 36%'
  const downPayment = optional(f.down) ?? 0
  if (!Number.isFinite(downPayment) || downPayment < 0 || (Number.isFinite(price) && downPayment >= price)) {
    errors.downPayment = 'From ₹0 up to less than the price'
  }
  const processingFee = optional(f.fee) ?? 0
  if (!Number.isFinite(processingFee) || processingFee < 0 || (Number.isFinite(price) && processingFee > price)) {
    errors.processingFee = 'From ₹0 up to the price'
  }
  if (Object.keys(errors).length) return { errors }
  return {
    errors,
    input: { label: f.label.trim() || undefined, price, mode: 'emi', tenureMonths, annualRate, downPayment, processingFee },
  }
}

const FieldError = ({ message }: { message?: string }) =>
  message ? <p role='alert' className='text-[11px] text-neg'>{message}</p> : null

/** "Can I afford this?" form. Each run adds a scenario on the page. */
const Simulator = ({ disabled, disabledReason, onRun }: Props) => {
  const [label, setLabel] = useState('')
  const [price, setPrice] = useState('')
  const [mode, setMode] = useState<ScenarioInput['mode']>('emi')
  const [tenure, setTenure] = useState('')
  const [rate, setRate] = useState('')
  const [down, setDown] = useState('')
  const [fee, setFee] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [running, setRunning] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const { input, errors: found } = validate({ label, price, mode, tenure, rate, down, fee })
    setErrors(found)
    if (!input) return
    setRunning(true)
    try {
      await onRun(input)
      setLabel('')
      setPrice('')
    } catch (err) {
      const field = err instanceof CashFlowError ? err.field : undefined
      setErrors(field && field !== 'scenarios' ? { [field]: errorText(err) } : { form: errorText(err) })
    } finally {
      setRunning(false)
    }
  }

  const invalid = (key: keyof Errors) => (errors[key] ? true : undefined)

  return (
    <form onSubmit={submit} noValidate className='flex flex-col gap-4'>
      <div className='flex rounded-lg border border-line p-0.5 text-sm self-start' role='group' aria-label='How you pay'>
        {([['emi', 'On EMI'], ['one_time', 'Pay at once']] as const).map(([key, text]) => (
          <button
            key={key}
            type='button'
            onClick={() => setMode(key)}
            aria-pressed={mode === key}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${mode === key ? 'bg-control-hover text-ink font-medium' : 'text-ink-subtle hover:text-ink'}`}
          >
            {text}
          </button>
        ))}
      </div>

      <div className='grid gap-3 sm:grid-cols-2'>
        <Field label='What is it? (optional)'>
          {(id) => <input id={id} maxLength={60} placeholder='e.g. New phone' value={label} onChange={e => setLabel(e.target.value)} className={inputClass} />}
        </Field>
        <Field label='Price (₹)'>
          {(id) => (
            <>
              <input id={id} inputMode='decimal' placeholder='e.g. 60,000' value={price} onChange={e => setPrice(e.target.value)} aria-invalid={invalid('price')} className={`${inputClass} tabular-nums`} />
              <FieldError message={errors.price} />
            </>
          )}
        </Field>

        {mode === 'emi' && (
          <>
            <Field label='Tenure'>
              {(id) => (
                <>
                  <select id={id} value={tenure} onChange={e => setTenure(e.target.value)} aria-invalid={invalid('tenureMonths')} className={`${inputClass} cursor-pointer`}>
                    <option value='' disabled>Choose months</option>
                    {TENURES.map(n => <option key={n} value={n}>{n} months</option>)}
                  </select>
                  <FieldError message={errors.tenureMonths} />
                </>
              )}
            </Field>
            <Field label='Interest per year (%)' hint='Leave empty for no cost EMI (0%)'>
              {(id) => (
                <>
                  <input id={id} inputMode='decimal' placeholder='0' value={rate} onChange={e => setRate(e.target.value)} aria-invalid={invalid('annualRate')} className={`${inputClass} tabular-nums`} />
                  <FieldError message={errors.annualRate} />
                </>
              )}
            </Field>
            <Field label='Down payment (₹)'>
              {(id) => (
                <>
                  <input id={id} inputMode='decimal' placeholder='0' value={down} onChange={e => setDown(e.target.value)} aria-invalid={invalid('downPayment')} className={`${inputClass} tabular-nums`} />
                  <FieldError message={errors.downPayment} />
                </>
              )}
            </Field>
            <Field label='Processing fee (₹)'>
              {(id) => (
                <>
                  <input id={id} inputMode='decimal' placeholder='0' value={fee} onChange={e => setFee(e.target.value)} aria-invalid={invalid('processingFee')} className={`${inputClass} tabular-nums`} />
                  <FieldError message={errors.processingFee} />
                </>
              )}
            </Field>
          </>
        )}
      </div>

      {errors.form && <p role='alert' className='text-xs text-neg'>{errors.form}</p>}

      <div className='flex flex-wrap items-center justify-end gap-3'>
        {disabled && disabledReason && <p className='text-xs text-ink-subtle'>{disabledReason}</p>}
        <button
          type='submit'
          disabled={disabled || running}
          className='flex items-center gap-2 rounded-lg bg-action hover:bg-action-hover text-on-action px-4 py-2 text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default'
        >
          {running ? <Loader2 className='size-4 animate-spin' /> : <Plus className='size-4' />}
          Check it
        </button>
      </div>
    </form>
  )
}

export default Simulator
