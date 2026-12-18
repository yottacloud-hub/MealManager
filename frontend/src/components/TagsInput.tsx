import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Plus, Tag, X } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { recipesQuery } from '../lib/queries'

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

/**
 * Catégories d'une recette : celles déjà utilisées sont proposées (les plus
 * fréquentes d'abord), et on peut toujours en saisir une nouvelle.
 */
export function TagsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const recipes = useQuery(recipesQuery)
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // catégories existantes, triées par fréquence d'utilisation
  const known = useMemo(() => {
    const m = new Map<string, { label: string; n: number }>()
    for (const r of recipes.data ?? [])
      for (const t of r.tags) {
        const k = norm(t)
        const e = m.get(k)
        if (e) e.n++
        else m.set(k, { label: t, n: 1 })
      }
    return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'fr')).map((x) => x.label)
  }, [recipes.data])

  const selected = new Set(value.map(norm))
  const q = norm(text)
  const suggestions = known.filter((t) => !selected.has(norm(t)) && (!q || norm(t).includes(q)))

  function add(raw: string) {
    const t = raw.trim().replace(/\s+/g, ' ')
    if (!t) return
    // même catégorie à la casse ou aux accents près : on reprend l'orthographe existante
    const label = known.find((k) => norm(k) === norm(t)) ?? t.charAt(0).toUpperCase() + t.slice(1)
    if (!selected.has(norm(label))) onChange([...value, label])
    setText('')
  }
  const remove = (t: string) => onChange(value.filter((x) => x !== t))

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      // Entrée sur un début de mot : on prend la suggestion si elle est unique
      add(suggestions.length === 1 && q && !known.some((k) => norm(k) === q) ? suggestions[0] : text)
    } else if (e.key === 'Backspace' && !text && value.length) {
      remove(value[value.length - 1])
    }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div
        onClick={() => inputRef.current?.focus()}
        className="flex min-h-12 cursor-text flex-wrap items-center gap-1.5 rounded-2xl border border-line bg-surface px-2 py-1.5 transition focus-within:border-accent/50 focus-within:ring-4 focus-within:ring-accent/10"
      >
        {value.map((t) => (
          <span
            key={t}
            className="inline-flex h-8 items-center gap-1 rounded-full bg-ink pr-1 pl-3 text-sm font-medium text-bg"
          >
            {t}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                remove(t)
              }}
              aria-label={`Retirer ${t}`}
              className="flex size-6 items-center justify-center rounded-full hover:bg-bg/20"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => {
            const v = e.target.value
            // coller « Plat, Hiver » : plusieurs catégories d'un coup
            if (v.includes(',')) {
              const parts = v.split(',')
              parts.slice(0, -1).forEach(add)
              setText(parts[parts.length - 1])
            } else setText(v)
          }}
          onKeyDown={onKeyDown}
          onBlur={() => text.trim() && add(text)}
          enterKeyHint="done"
          placeholder={value.length ? 'Ajouter…' : 'Plat, Hiver, Végétarien…'}
          aria-label="Ajouter une catégorie"
          className="h-8 min-w-28 flex-1 bg-transparent px-2 text-[15px] outline-none placeholder:text-muted/70"
        />
      </div>
      {(suggestions.length > 0 || text.trim()) && (
        <div className="flex flex-wrap gap-1.5">
          {text.trim() && !known.some((k) => norm(k) === q) && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(text)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-accent/50 px-3 text-sm font-medium text-accent hover:bg-accent-soft"
            >
              <Plus className="size-3.5" /> Créer « {text.trim()} »
            </button>
          )}
          {suggestions.slice(0, q ? 12 : 24).map((t) => (
            <button
              key={t}
              type="button"
              // garde le clavier ouvert sur mobile
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(t)}
              className={clsx(
                'inline-flex h-8 items-center gap-1 rounded-full bg-surface-2 px-3 text-sm font-medium text-ink/80 transition hover:bg-line',
              )}
            >
              <Tag className="size-3.5 text-muted" /> {t}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
