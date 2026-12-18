import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Plus, Store as StoreIcon, X } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type Dispatch,
  type KeyboardEvent,
  type SetStateAction,
} from 'react'
import { api } from '../lib/api'
import { storesQuery } from '../lib/queries'
import { StoreDot, StorePicker } from './stores'

/**
 * store : id du magasin, 0 = aucun magasin (choix explicite), null = inconnu / inchangé
 */
export interface IngredientRow {
  key: number
  text: string
  store: number | null
}

let seq = 0
export const newRow = (text = '', store: number | null = null): IngredientRow => ({ key: ++seq, text, store })

/** Magasins retenus pour une liste d'ingrédients (null si hors ligne). */
export async function lookupStores(items: string[]): Promise<(number | null)[] | null> {
  if (!items.some((t) => t.trim())) return items.map(() => null)
  try {
    const r = await api<(number | null)[]>('/api/stores/lookup', { method: 'POST', json: { items } })
    return r.map((x) => x ?? 0)
  } catch {
    return null
  }
}

export function IngredientsEditor({
  rows,
  onChange,
  hint = true,
  placeholder = '200 g de farine',
}: {
  rows: IngredientRow[]
  onChange: Dispatch<SetStateAction<IngredientRow[]>>
  hint?: boolean
  placeholder?: string
}) {
  const stores = useQuery(storesQuery)
  const inputs = useRef(new Map<number, HTMLInputElement>())
  const focusKey = useRef<number | null>(null) // ligne à focaliser après le prochain rendu
  const [picker, setPicker] = useState<IngredientRow | null>(null)

  useEffect(() => {
    if (focusKey.current !== null) {
      inputs.current.get(focusKey.current)?.focus()
      focusKey.current = null
    }
  }, [rows])

  // mises à jour fonctionnelles : une suggestion de magasin qui arrive après coup
  // ne doit pas écraser les lignes ajoutées entre-temps
  const update = (key: number, patch: Partial<IngredientRow>) =>
    onChange((cur) => cur.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const insertAfter = (key: number | null, added: IngredientRow[]) => {
    onChange((cur) => {
      const i = key === null ? cur.length : cur.findIndex((r) => r.key === key) + 1
      return [...cur.slice(0, i), ...added, ...cur.slice(i)]
    })
    focusKey.current = added[added.length - 1].key
  }
  const remove = (key: number) => {
    const i = rows.findIndex((r) => r.key === key)
    const next = rows.filter((r) => r.key !== key)
    if (next.length) focusKey.current = next[Math.max(0, i - 1)].key
    onChange((cur) => cur.filter((r) => r.key !== key))
  }

  // Ingrédient nouveau ou modifié : on propose le magasin déjà retenu pour lui
  async function suggest(row: IngredientRow) {
    if (row.store !== null || !row.text.trim()) return
    const r = await lookupStores([row.text])
    // seulement si le texte n'a pas changé entre-temps et qu'aucun magasin n'a été choisi
    if (r?.[0])
      onChange((cur) =>
        cur.map((x) => (x.key === row.key && x.store === null && x.text === row.text ? { ...x, store: r[0] } : x)),
      )
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>, row: IngredientRow) {
    if (e.key === 'Enter') {
      e.preventDefault()
      insertAfter(row.key, [newRow()])
    } else if (e.key === 'Backspace' && row.text === '' && rows.length > 1) {
      e.preventDefault()
      remove(row.key)
    }
  }

  // Coller une liste (plusieurs lignes) : une ligne par ingrédient
  function onPaste(e: ClipboardEvent<HTMLInputElement>, row: IngredientRow) {
    const lines = e.clipboardData
      .getData('text')
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
      .filter(Boolean)
    if (lines.length < 2) return
    e.preventDefault()
    // ligne vide : elle reçoit le premier ingrédient ; sinon tout est ajouté en dessous
    const reuse = row.text.trim() === ''
    const added = (reuse ? lines.slice(1) : lines).map((t) => newRow(t))
    if (reuse) update(row.key, { text: lines[0], store: null })
    if (added.length) insertAfter(row.key, added)
    for (const r of reuse ? [{ ...row, text: lines[0] }, ...added] : added) void suggest(r)
  }

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {rows.map((row) => {
          const store = row.store ? stores.data?.find((s) => s.id === row.store) : undefined
          return (
            <li
              key={row.key}
              className="group flex items-center gap-1 rounded-2xl border border-line bg-surface pr-1 transition focus-within:border-accent/50 focus-within:ring-4 focus-within:ring-accent/10"
            >
              <input
                ref={(el) => {
                  if (el) inputs.current.set(row.key, el)
                  else inputs.current.delete(row.key)
                }}
                value={row.text}
                onChange={(e) => update(row.key, { text: e.target.value, store: row.text.trim() ? row.store : null })}
                onBlur={() => suggest(row)}
                onKeyDown={(e) => onKeyDown(e, row)}
                onPaste={(e) => onPaste(e, row)}
                enterKeyHint="next"
                placeholder={placeholder}
                aria-label="Ingrédient"
                className="h-12 min-w-0 flex-1 bg-transparent pl-4 text-[15px] outline-none placeholder:text-muted/70"
              />
              <button
                type="button"
                onClick={() => setPicker(row)}
                title="Où l’acheter ?"
                className={clsx(
                  'inline-flex h-9 max-w-36 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition',
                  store ? 'bg-surface-2 text-ink hover:brightness-95' : 'text-muted hover:bg-surface-2 hover:text-ink',
                )}
              >
                {store ? <StoreDot color={store.color} /> : <StoreIcon className="size-4" />}
                <span className={clsx('truncate', !store && 'sr-only sm:not-sr-only')}>
                  {store ? store.name : 'Magasin'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => (rows.length > 1 ? remove(row.key) : update(row.key, { text: '', store: null }))}
                aria-label="Supprimer l’ingrédient"
                className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-red-600"
              >
                <X className="size-4" />
              </button>
            </li>
          )
        })}
      </ul>
      <button
        type="button"
        onClick={() => insertAfter(null, [newRow()])}
        className="flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line text-sm font-medium text-muted transition hover:border-accent/50 hover:text-accent"
      >
        <Plus className="size-4" /> Ajouter un ingrédient
      </button>
      {hint && (
        <p className="text-xs text-muted">
          Astuce : Entrée passe à la ligne suivante, et coller une liste crée une ligne par ingrédient. Le magasin est
          retenu pour cet ingrédient dans toutes les recettes et la liste de courses.
        </p>
      )}
      {picker && (
        <StorePicker
          open
          onClose={() => setPicker(null)}
          itemText={picker.text || 'Cet ingrédient'}
          current={picker.store || null}
          onPick={(id) => update(picker.key, { store: id ?? 0 })}
        />
      )}
    </div>
  )
}
