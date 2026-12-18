import { Plus, Split, X } from 'lucide-react'
import type { Dispatch, SetStateAction } from 'react'
import type { ChoiceGroup } from '../lib/api'
import { IngredientsEditor, newRow, type IngredientRow } from './IngredientsEditor'
import { Input } from './ui'

let seq = 0
export interface OptionDraft {
  key: number
  name: string
  rows: IngredientRow[]
}
export interface GroupDraft {
  key: number
  label: string
  options: OptionDraft[]
}

const newOption = (name = '', ingredients: string[] = []): OptionDraft => ({
  key: ++seq,
  name,
  rows: ingredients.length ? ingredients.map((t) => newRow(t)) : [newRow()],
})
const newGroup = (): GroupDraft => ({ key: ++seq, label: 'Accompagnement', options: [newOption(), newOption()] })

export const toDrafts = (groups: ChoiceGroup[] | undefined): GroupDraft[] =>
  (groups ?? []).map((g) => ({
    key: ++seq,
    label: g.label,
    options: g.options.map((o) => newOption(o.name, o.ingredients)),
  }))

export const fromDrafts = (groups: GroupDraft[]) => ({
  choices: groups.map((g) => ({
    label: g.label,
    options: g.options.map((o) => ({ name: o.name, ingredients: o.rows.map((r) => r.text) })),
  })),
  // 0 = aucun magasin, null = inchangé
  choice_stores: groups.map((g) => g.options.map((o) => o.rows.map((r) => r.store))),
})

/** Ingrédients au choix : « Accompagnement » = Frites ou Légumes, demandé à l'ajout au menu */
export function ChoicesEditor({
  groups,
  onChange,
}: {
  groups: GroupDraft[]
  onChange: Dispatch<SetStateAction<GroupDraft[]>>
}) {
  const setGroup = (key: number, fn: (g: GroupDraft) => GroupDraft) =>
    onChange((gs) => gs.map((g) => (g.key === key ? fn(g) : g)))
  const setOption = (gk: number, ok: number, fn: (o: OptionDraft) => OptionDraft) =>
    setGroup(gk, (g) => ({ ...g, options: g.options.map((o) => (o.key === ok ? fn(o) : o)) }))
  // adaptateur pour l'éditeur d'ingrédients (mises à jour fonctionnelles)
  const rowsSetter =
    (gk: number, ok: number): Dispatch<SetStateAction<IngredientRow[]>> =>
    (action) =>
      setOption(gk, ok, (o) => ({ ...o, rows: typeof action === 'function' ? action(o.rows) : action }))

  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => (
        <div key={g.key} className="rounded-3xl border border-line p-3 sm:p-4">
          <div className="mb-3 flex items-center gap-2">
            <Split className="size-4 shrink-0 text-accent" />
            <Input
              value={g.label}
              onChange={(e) => setGroup(g.key, (x) => ({ ...x, label: e.target.value }))}
              placeholder="Accompagnement"
              aria-label="Nom du choix"
              className="h-10 font-medium"
            />
            <button
              type="button"
              onClick={() => onChange((gs) => gs.filter((x) => x.key !== g.key))}
              aria-label="Supprimer ce choix"
              className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-red-600"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="flex flex-col gap-3">
            {g.options.map((o, i) => (
              <div key={o.key} className="rounded-2xl bg-surface-2/50 p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="shrink-0 text-xs font-semibold tracking-wide text-muted uppercase">
                    {i === 0 ? 'Option' : 'ou'}
                  </span>
                  <Input
                    value={o.name}
                    onChange={(e) => setOption(g.key, o.key, (x) => ({ ...x, name: e.target.value }))}
                    placeholder={i === 0 ? 'Frites' : 'Légumes'}
                    aria-label="Nom de l’option"
                    className="h-10 font-medium"
                  />
                  {g.options.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setGroup(g.key, (x) => ({ ...x, options: x.options.filter((y) => y.key !== o.key) }))
                      }
                      aria-label="Supprimer cette option"
                      className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-red-600"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
                <IngredientsEditor
                  rows={o.rows}
                  onChange={rowsSetter(g.key, o.key)}
                  hint={false}
                  placeholder={i === 0 ? '1 kg de frites' : '400 g de haricots verts'}
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() => setGroup(g.key, (x) => ({ ...x, options: [...x.options, newOption()] }))}
              className="inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-soft"
            >
              <Plus className="size-4" /> Ajouter une option
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange((gs) => [...gs, newGroup()])}
        className="flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line text-sm font-medium text-muted transition hover:border-accent/50 hover:text-accent"
      >
        <Split className="size-4" /> Ajouter un choix (ex. frites ou légumes)
      </button>
    </div>
  )
}
