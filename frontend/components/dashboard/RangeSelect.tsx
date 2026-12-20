'use client'

import { ChevronDown } from 'lucide-react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { RANGES, type RangeKey } from '@/lib/dashboard'

type Props = {
  value: RangeKey
  onChange: (value: RangeKey) => void
  label: string
}

const RangeSelect = ({ value, onChange, label }: Props) => {
  return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Period: ${label}`}
          className='flex items-center gap-2 bg-panel border border-line hover:bg-control rounded-lg h-10 px-3 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap'
        >
          {label}
          <ChevronDown size={14} className='text-ink-muted' />
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='bg-panel border-line text-ink'>
          <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as RangeKey)}>
            {RANGES.map(r => (
              <DropdownMenuRadioItem key={r.key} value={r.key} className='focus:bg-control focus:text-ink'>
                {r.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
  )
}

export default RangeSelect
