import { Soup } from 'lucide-react'
import { leftoversFor } from '../lib/dates'
import { Switch } from './ui'

/** « Il y en aura assez pour le soir » : le plat est aussi prévu au repas suivant */
export function LeftoversToggle({
  day,
  slot,
  slots,
  checked,
  onChange,
}: {
  day: string
  slot: string
  slots: string[]
  checked: boolean
  onChange: (v: boolean) => void
}) {
  const label = `Il y en aura assez ${leftoversFor(day, slot, slots)}`
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-3">
      <Soup className="size-4 shrink-0 text-sage" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted">
          Prévu aussi au repas suivant, sans le compter deux fois dans les courses.
        </div>
      </div>
      <Switch label={label} checked={checked} onChange={onChange} />
    </label>
  )
}

/** Petit repère sur un repas de restes */
export function LeftoversBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2 py-0.5 text-[11px] font-semibold text-sage">
      <Soup className="size-3" /> Restes
    </span>
  )
}
