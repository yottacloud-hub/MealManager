import { Heart, Shuffle } from 'lucide-react'
import { useState } from 'react'
import { DifficultyFilter } from './difficulty'
import { Button, Modal, Switch } from './ui'

export interface AutofillOptions {
  difficulties: number[] // vide = tous les niveaux
  easy_weekdays: boolean
  favorites_only: boolean
}

const KEY = 'mm.autofill'
const DEFAULTS: AutofillOptions = { difficulties: [1, 2, 3], easy_weekdays: false, favorites_only: false }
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
            localStorage.setItem(KEY, JSON.stringify(o))
            onRun(o)
          }}
        >
          <Shuffle className="size-4" /> Compléter
        </Button>
      </div>
    </Modal>
  )
}
