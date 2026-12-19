import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, Heart, Shuffle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { recipesQuery } from '../lib/queries'
import { DifficultyFilter } from './difficulty'
import { Button, Modal, Switch } from './ui'

export interface AutofillOptions {
  difficulties: number[] // vide = tous les niveaux
  easy_weekdays: boolean
  favorites_only: boolean
  tags: string[] // types de plat (vide = tous)
  avoid_weeks: number // ne pas reprendre une recette servie ces N dernières semaines
}

const KEY = 'mm.autofill'
const DEFAULTS: AutofillOptions = {
  difficulties: [1, 2, 3],
  easy_weekdays: false,
  favorites_only: false,
  tags: [],
  avoid_weeks: 2,
}
const AVOID = [0, 1, 2, 3, 4]
function load(): AutofillOptions {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return DEFAULTS
  }
}

/** « Compléter au hasard » : choix des difficultés avant de remplir la semaine */
export function AutofillModal({
  open,
  onClose,
  onRun,
  loading,
}: {
  open: boolean
  onClose: () => void
  onRun: (o: AutofillOptions) => void
  loading?: boolean
}) {
  const [o, setO] = useState<AutofillOptions>(load)
  const all = o.difficulties.length === 3
  // catégories existantes, les plus utilisées d'abord
  const recipes = useQuery(recipesQuery)
  const tags = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of recipes.data ?? []) for (const t of r.tags) m.set(t, (m.get(t) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))
  }, [recipes.data])
  // types de plat mémorisés qui n'existent plus : ignorés
  const picked = o.tags.filter((t) => tags.some(([x]) => x === t))
  const toggleTag = (t: string) =>
    setO({ ...o, tags: picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t] })
  const row = (
    label: string,
    desc: string,
    checked: boolean,
    onChange: (v: boolean) => void,
    icon?: React.ReactNode,
  ) => (
    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-3">
      {icon}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted">{desc}</div>
      </div>
      <Switch label={label} checked={checked} onChange={onChange} />
    </label>
  )
  return (
    <Modal open={open} onClose={onClose} title="Compléter la semaine">
      <div className="flex flex-col gap-5">
        <p className="-mt-1 text-sm text-muted">
          Les repas vides sont remplis au hasard, sans toucher à ceux déjà prévus.
        </p>
        <div>
          <div className="mb-2 text-sm font-medium">Difficulté des recettes</div>
          <DifficultyFilter value={o.difficulties} onChange={(difficulties) => setO({ ...o, difficulties })} />
          <p className="mt-2 text-xs text-muted">
            {all
              ? 'Toutes les recettes, y compris celles sans difficulté renseignée.'
              : o.difficulties.length
                ? 'Seules les recettes de ces niveaux sont proposées.'
                : 'Choisissez au moins un niveau.'}
          </p>
        </div>
        {tags.length > 0 && (
          <div>
            <div className="mb-2 text-sm font-medium">Type de plat</div>
            <div className="flex flex-wrap gap-1.5">
              {tags.map(([t, n]) => {
                const on = picked.includes(t)
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleTag(t)}
                    className={clsx(
                      'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition',
                      on ? 'border-ink bg-ink text-bg' : 'border-line text-ink/80 hover:border-ink/30',
                    )}
                  >
                    {on && <Check className="size-3.5" />}
                    {t}
                    <span className={clsx('text-xs', on ? 'text-bg/70' : 'text-muted')}>{n}</span>
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-xs text-muted">
              {picked.length
                ? `Seules les recettes classées ${picked.map((t) => `« ${t} »`).join(' ou ')} sont proposées.`
                : 'Aucun choisi : tous les types de plat.'}
            </p>
          </div>
        )}
        <div>
          <div className="mb-2 text-sm font-medium">Éviter les recettes servies récemment</div>
          <div className="grid grid-cols-5 gap-1.5">
            {AVOID.map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={o.avoid_weeks === w}
                onClick={() => setO({ ...o, avoid_weeks: w })}
                className={clsx(
                  'h-10 rounded-2xl border text-sm font-medium transition',
                  o.avoid_weeks === w ? 'border-ink bg-ink text-bg' : 'border-line text-muted hover:border-ink/30',
                )}
              >
                {w === 0 ? 'Non' : `${w} sem.`}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">
            {o.avoid_weeks
              ? `Pas de recette servie ces ${o.avoid_weeks > 1 ? `${o.avoid_weeks} dernières semaines` : 'derniers 7 jours'} ; s’il n’y en a pas assez, celles servies il y a le plus longtemps passent d’abord.`
              : 'Les recettes peuvent revenir d’une semaine sur l’autre (jamais deux fois dans la même semaine si possible).'}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          {row(
            'Facile en semaine',
            'Du lundi au vendredi : plats faciles uniquement. Le week-end suit les niveaux ci-dessus.',
            o.easy_weekdays,
            (easy_weekdays) => setO({ ...o, easy_weekdays }),
          )}
          {row(
            'Favoris uniquement',
            'Seulement les recettes marquées d’un cœur.',
            o.favorites_only,
            (favorites_only) => setO({ ...o, favorites_only }),
            <Heart className="size-4 shrink-0 text-accent" />,
          )}
        </div>
        <Button
          size="lg"
          loading={loading}
          disabled={!o.difficulties.length}
          onClick={() => {
            const opts = { ...o, tags: picked }
            localStorage.setItem(KEY, JSON.stringify(opts))
            onRun(opts)
          }}
        >
          <Shuffle className="size-4" /> Compléter
        </Button>
      </div>
    </Modal>
  )
}
