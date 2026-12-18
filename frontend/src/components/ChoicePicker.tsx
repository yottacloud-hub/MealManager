import clsx from 'clsx'
import { Check } from 'lucide-react'
import { useState } from 'react'
import type { ChoiceGroup, PlanEntry } from '../lib/api'
import { Button, Modal } from './ui'

/** Noms des options retenues pour un repas (« Frites ») — la première par défaut. */
export function chosenNames(groups: ChoiceGroup[] | undefined, picks: number[] | undefined): string[] {
  return (groups ?? []).map((g, i) => {
    const j = picks?.[i]
    return (g.options[j !== undefined && j >= 0 && j < g.options.length ? j : 0] ?? g.options[0])?.name ?? ''
  })
}

export const entryChoices = (e: PlanEntry) => chosenNames(e.recipe?.choices, e.choices).filter(Boolean)

/** Liste d'options cliquables pour un choix */
export function ChoiceOptions({
  group,
  value,
  onChange,
}: {
  group: ChoiceGroup
  value: number | undefined
  onChange: (i: number) => void
}) {
  return (
    <div className="grid gap-1.5">
      {group.options.map((o, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onChange(i)}
          className={clsx(
            'flex min-h-14 items-center gap-3 rounded-2xl px-4 py-2 text-left transition active:scale-[0.99]',
            value === i ? 'bg-ink text-bg' : 'bg-surface-2/70 hover:bg-surface-2',
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="font-medium">{o.name}</div>
            {o.ingredients.length > 0 && (
              <div className={clsx('truncate text-xs', value === i ? 'text-bg/70' : 'text-muted')}>
                {o.ingredients.join(' · ')}
              </div>
            )}
          </div>
          {value === i && <Check className="size-4 shrink-0" />}
        </button>
      ))}
    </div>
  )
}

/** Demandé à l'ajout d'une recette « au choix » dans le menu */
export function ChoicePicker({
  recipeName,
  groups,
  onPick,
  onClose,
}: {
  recipeName: string
  groups: ChoiceGroup[]
  onPick: (choices: number[]) => void
  onClose: () => void
}) {
  const [picks, setPicks] = useState<(number | undefined)[]>(() => groups.map(() => undefined))
  const single = groups.length === 1
  const complete = picks.every((p) => p !== undefined)
  return (
    <Modal open onClose={onClose} title={recipeName}>
      <div className="flex flex-col gap-5">
        {groups.map((g, gi) => (
          <div key={gi}>
            <div className="mb-2 text-sm font-medium text-muted">{g.label || 'Au choix'}</div>
            <ChoiceOptions
              group={g}
              value={picks[gi]}
              onChange={(i) => {
                // un seul choix : on valide directement
                if (single) return onPick([i])
                setPicks((p) => p.map((x, k) => (k === gi ? i : x)))
              }}
            />
          </div>
        ))}
        {!single && (
          <Button size="lg" disabled={!complete} onClick={() => onPick(picks as number[])}>
            Ajouter au menu
          </Button>
        )}
      </div>
    </Modal>
  )
}
