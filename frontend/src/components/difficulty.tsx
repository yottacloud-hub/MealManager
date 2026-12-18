import clsx from 'clsx'
import { Check } from 'lucide-react'

/** Échelle de difficulté des recettes */
export const DIFFICULTIES = [
  { value: 1, label: 'Facile', tone: 'bg-sage-soft text-sage', dot: 'bg-sage' },
  {
    value: 2,
    label: 'Moyen',
    tone: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    dot: 'bg-amber-500',
  },
  {
    value: 3,
    label: 'Difficile',
    tone: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
    dot: 'bg-red-500',
  },
] as const

export const difficultyLabel = (v: number | null | undefined) => DIFFICULTIES.find((d) => d.value === v)?.label ?? ''

/** Petites barres (1 à 3) façon indicateur de niveau */
export function DifficultyBars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={clsx('inline-flex items-end gap-[2px]', className)} aria-hidden>
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          className={clsx('w-[3px] rounded-full bg-current', i > value && 'opacity-25')}
          style={{ height: 4 + i * 3 }}
        />
      ))}
    </span>
  )
}

export function DifficultyBadge({ value, className }: { value: number | null | undefined; className?: string }) {
  const d = DIFFICULTIES.find((x) => x.value === value)
  if (!d) return null
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
        d.tone,
        className,
      )}
    >
      <DifficultyBars value={d.value} /> {d.label}
    </span>
  )
}

/** Choix de la difficulté (un second appui sur le niveau choisi l'enlève) */
export function DifficultyPicker({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {DIFFICULTIES.map((d) => (
        <button
          key={d.value}
          type="button"
          onClick={() => onChange(value === d.value ? null : d.value)}
          aria-pressed={value === d.value}
          className={clsx(
            'inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition',
            value === d.value ? 'border-ink bg-ink text-bg' : 'border-line hover:border-ink/30',
          )}
        >
          <DifficultyBars value={d.value} /> {d.label}
        </button>
      ))}
    </div>
  )
}

/** Sélection multiple (remplissage automatique) */
export function DifficultyFilter({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {DIFFICULTIES.map((d) => {
        const on = value.includes(d.value)
        return (
          <button
            key={d.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== d.value) : [...value, d.value].sort())}
            className={clsx(
              'flex h-12 items-center justify-center gap-2 rounded-2xl border text-sm font-medium transition',
              on ? 'border-ink bg-ink text-bg' : 'border-line text-muted hover:border-ink/30',
            )}
          >
            {on ? <Check className="size-4" /> : <DifficultyBars value={d.value} />} {d.label}
          </button>
        )
      })}
    </div>
  )
}
