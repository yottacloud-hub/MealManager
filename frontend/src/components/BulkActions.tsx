import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Gauge, Heart, Minus, Tag, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, type RecipeSummary } from '../lib/api'
import { DIFFICULTIES, DifficultyBars } from './difficulty'
import { TagsInput } from './TagsInput'
import { Button, Modal, useToast } from './ui'

interface BulkBody {
  ids: number[]
  difficulty?: number
  add_tags?: string[]
  remove_tags?: string[]
  favorite?: boolean
  delete?: boolean
}

/** Barre d'actions de la sélection multiple (liste des recettes) */
export function BulkActions({ selected, onDeleted }: { selected: RecipeSummary[]; onDeleted: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [modal, setModal] = useState<null | 'tags' | 'difficulty' | 'delete'>(null)
  const n = selected.length
  const plural = n > 1 ? 's' : ''
  const run = useMutation({
    mutationFn: (b: Omit<BulkBody, 'ids'>) =>
      api<{ updated?: number; deleted?: number }>('/api/recipes/bulk', {
        method: 'POST',
        json: { ids: selected.map((r) => r.id), ...b },
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['recipes'] })
      qc.invalidateQueries({ queryKey: ['recipe'] })
      setModal(null)
      if (r.deleted !== undefined) {
        toast(`${r.deleted} recette${r.deleted > 1 ? 's' : ''} supprimée${r.deleted > 1 ? 's' : ''}`)
        onDeleted()
      } else toast(`${n} recette${plural} mise${plural} à jour`)
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })
  // signale la barre au reste de l'appli (la bannière de mise à jour se place au-dessus)
  useEffect(() => {
    document.body.classList.add('mm-bulk')
    return () => document.body.classList.remove('mm-bulk')
  }, [])
  const allFav = n > 0 && selected.every((r) => r.favorite)

  const action = (label: string, icon: React.ReactNode, onClick: () => void, danger?: boolean) => (
    <button
      type="button"
      disabled={!n || run.isPending}
      onClick={onClick}
      className={clsx(
        'flex flex-1 flex-col items-center gap-1 rounded-2xl px-2 py-2 text-xs font-medium transition disabled:opacity-40 sm:flex-row sm:justify-center sm:gap-2 sm:text-sm',
        danger ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40' : 'hover:bg-surface-2',
      )}
    >
      {icon}
      {label}
    </button>
  )

  return (
    <>
      <div className="animate-pop fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] z-40 mx-auto max-w-2xl rounded-[24px] border border-line bg-surface p-2 shadow-2xl lg:bottom-6 lg:left-72">
        <div className="px-2 pt-1 pb-1.5 text-center text-sm font-medium text-muted sm:text-left">
          {n ? `${n} recette${plural} sélectionnée${plural}` : 'Touchez les recettes à classer'}
        </div>
        <div className="flex gap-1">
          {action('Catégories', <Tag className="size-5 sm:size-4" />, () => setModal('tags'))}
          {action('Difficulté', <Gauge className="size-5 sm:size-4" />, () => setModal('difficulty'))}
          {action(
            allFav ? 'Retirer' : 'Favoris',
            <Heart className={clsx('size-5 sm:size-4', allFav && 'fill-current text-accent')} />,
            () => run.mutate({ favorite: !allFav }),
          )}
          {action('Supprimer', <Trash2 className="size-5 sm:size-4" />, () => setModal('delete'), true)}
        </div>
      </div>

      {modal === 'tags' && (
        <TagsModal
          selected={selected}
          loading={run.isPending}
          onClose={() => setModal(null)}
          onApply={(b) => run.mutate(b)}
        />
      )}

      <Modal open={modal === 'difficulty'} onClose={() => setModal(null)} title="Difficulté">
        <p className="-mt-1 mb-4 text-sm text-muted">
          Pour {n} recette{plural}.
        </p>
        <div className="grid gap-1.5">
          {DIFFICULTIES.map((d) => (
            <button
              key={d.value}
              disabled={run.isPending}
              onClick={() => run.mutate({ difficulty: d.value })}
              className="flex h-14 items-center gap-3 rounded-2xl bg-surface-2/70 px-4 text-left font-medium transition hover:bg-surface-2"
            >
              <span className={clsx('flex size-8 items-center justify-center rounded-full', d.tone)}>
                <DifficultyBars value={d.value} />
              </span>
              {d.label}
            </button>
          ))}
          <button
            disabled={run.isPending}
            onClick={() => run.mutate({ difficulty: 0 })}
            className="flex h-12 items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium text-muted transition hover:bg-surface-2"
          >
            <Minus className="size-4" /> Retirer la difficulté
          </button>
        </div>
      </Modal>

      <Modal open={modal === 'delete'} onClose={() => setModal(null)} title={`Supprimer ${n} recette${plural} ?`}>
        <p className="mb-2 text-muted">Vous pourrez les récupérer pendant 6 mois depuis « Recettes supprimées » :</p>
        <p className="mb-6 line-clamp-4 text-sm">{selected.map((r) => r.name).join(' · ')}</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="lg" onClick={() => setModal(null)}>
            Annuler
          </Button>
          <Button
            size="lg"
            className="!bg-red-600"
            loading={run.isPending}
            onClick={() => run.mutate({ delete: true })}
          >
            Supprimer
          </Button>
        </div>
      </Modal>
    </>
  )
}

/** Ajouter des catégories à la sélection, ou retirer celles qu'elle contient */
function TagsModal({
  selected,
  loading,
  onClose,
  onApply,
}: {
  selected: RecipeSummary[]
  loading: boolean
  onClose: () => void
  onApply: (b: { add_tags: string[]; remove_tags: string[] }) => void
}) {
  const [add, setAdd] = useState<string[]>([])
  const [remove, setRemove] = useState<string[]>([])
  // catégories présentes dans la sélection, avec le nombre de recettes concernées
  const present = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of selected) for (const t of r.tags) m.set(t, (m.get(t) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))
  }, [selected])
  const n = selected.length
  return (
    <Modal open onClose={onClose} title="Catégories">
      <div className="flex flex-col gap-5">
        <div>
          <div className="mb-2 text-sm font-medium">Ajouter à {n > 1 ? `ces ${n} recettes` : 'cette recette'}</div>
          <TagsInput value={add} onChange={setAdd} />
        </div>
        {present.length > 0 && (
          <div>
            <div className="mb-2 text-sm font-medium">Retirer</div>
            <div className="flex flex-wrap gap-1.5">
              {present.map(([t, c]) => {
                const on = remove.includes(t)
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setRemove(on ? remove.filter((x) => x !== t) : [...remove, t])}
                    className={clsx(
                      'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition',
                      on ? 'bg-red-600 text-white line-through' : 'bg-surface-2 text-ink/80 hover:bg-line',
                    )}
                  >
                    {t}
                    <span className={clsx('text-xs', on ? 'text-white/80' : 'text-muted')}>{c}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <Button
          size="lg"
          loading={loading}
          disabled={!add.length && !remove.length}
          onClick={() => onApply({ add_tags: add, remove_tags: remove })}
        >
          Appliquer
        </Button>
      </div>
    </Modal>
  )
}
