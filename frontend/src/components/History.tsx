import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, CloudOff, History as HistoryIcon, RotateCcw } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type Recipe } from '../lib/api'
import { useOnline } from '../lib/offline'
import { Button, Modal, RecipeImage, useToast } from './ui'

const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

/** « Aujourd’hui à 09:36 », « Hier à 18:02 », « Lundi 14 décembre à 12:00 » */
export function formatWhen(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const day = same(d, today) ? 'Aujourd’hui' : same(d, yesterday) ? 'Hier' : dayFmt.format(d)
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} à ${timeFmt.format(d)}`
}

/** Cadre commun : hors ligne, chargement, liste vide */
function HistoryBody({
  pending,
  empty,
  emptyText,
  children,
}: {
  pending: boolean
  empty: boolean
  emptyText: string
  children: ReactNode
}) {
  const online = useOnline()
  if (!online)
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-surface-2/70 px-4 py-3 text-sm text-muted">
        <CloudOff className="size-4" /> Disponible une fois la connexion revenue.
      </div>
    )
  if (pending) return <div className="py-8 text-center text-sm text-muted">Chargement…</div>
  if (empty)
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted">
        <HistoryIcon className="size-6" />
        {emptyText}
      </div>
    )
  return <ul className="-mx-1 flex max-h-[60vh] flex-col gap-2 overflow-y-auto px-1">{children}</ul>
}

function RestoreButton({ loading, disabled, onClick }: { loading: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <Button size="sm" variant="secondary" loading={loading} disabled={disabled} onClick={onClick}>
      <RotateCcw className="size-3.5" /> Restaurer
    </Button>
  )
}

const who = (user: string, reason: string) => [user, reason].filter(Boolean).join(' · ')

// --- Recettes ------------------------------------------------------------------

interface RecipeVersion {
  id: number
  recipe_id: number
  created_at: string
  reason: string
  user: string
  name: string
  image: string
  changes: string[]
  ingredients: string[]
  instructions: string[]
  tags: string[]
}

function useRestoreRecipe(onDone: (r: Recipe) => void) {
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: (vid: number) => api<Recipe>(`/api/recipes/history/${vid}/restore`, { method: 'POST' }),
    onSuccess: (r) => {
      qc.setQueryData(['recipe', String(r.id)], r)
      qc.invalidateQueries({ queryKey: ['recipes'] })
      qc.invalidateQueries({ queryKey: ['recipe-history'] })
      qc.invalidateQueries({ queryKey: ['plan'] })
      toast('Recette restaurée')
      onDone(r)
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })
}

/** Versions précédentes d'une recette */
export function RecipeHistory({ recipeId, open, onClose }: { recipeId: number; open: boolean; onClose: () => void }) {
  const [openId, setOpenId] = useState<number | null>(null)
  const list = useQuery({
    queryKey: ['recipe-history', recipeId],
    queryFn: () => api<RecipeVersion[]>(`/api/recipes/${recipeId}/history`),
    enabled: open,
    staleTime: 0,
  })
  const restore = useRestoreRecipe(onClose)
  const versions = list.data ?? []
  return (
    <Modal open={open} onClose={onClose} title="Historique de la recette">
      <p className="-mt-1 mb-4 text-sm text-muted">
        Une version est gardée avant chaque modification. Restaurer remet la recette dans cet état ; la version actuelle
        reste récupérable.
      </p>
      <HistoryBody pending={list.isPending} empty={!versions.length} emptyText="Aucune modification pour l’instant.">
        {versions.map((v) => {
          const expanded = openId === v.id
          return (
            <li key={v.id} className="rounded-2xl bg-surface-2/60 p-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{formatWhen(v.created_at)}</div>
                  <div className="text-xs text-muted">{who(v.user, v.reason)}</div>
                </div>
                <RestoreButton
                  loading={restore.isPending && restore.variables === v.id}
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(v.id)}
                />
              </div>
              {v.changes.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted">Modifié depuis :</span>
                  {v.changes.map((c) => (
                    <span key={c} className="rounded-full bg-surface px-2 py-0.5 text-xs font-medium">
                      {c}
                    </span>
                  ))}
                </div>
              )}
              <button
                onClick={() => setOpenId(expanded ? null : v.id)}
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                aria-expanded={expanded}
              >
                <ChevronDown className={`size-3.5 transition ${expanded ? 'rotate-180' : ''}`} />
                {expanded ? 'Masquer' : 'Voir cette version'}
              </button>
              {expanded && (
                <div className="mt-2 flex gap-3 rounded-xl bg-surface p-3 text-sm">
                  {v.image && <RecipeImage image={v.image} name={v.name} className="size-16 shrink-0 rounded-xl" />}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{v.name}</div>
                    {v.tags.length > 0 && <div className="text-xs text-muted">{v.tags.join(' · ')}</div>}
                    {v.ingredients.length > 0 && (
                      <ul className="mt-1.5 list-disc pl-4 text-ink/80">
                        {v.ingredients.map((x, i) => (
                          <li key={i}>{x}</li>
                        ))}
                      </ul>
                    )}
                    {v.instructions.length > 0 && (
                      <div className="mt-1.5 text-xs text-muted">
                        {v.instructions.length} étape{v.instructions.length > 1 ? 's' : ''}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </HistoryBody>
    </Modal>
  )
}

/** Recettes supprimées, encore récupérables */
export function DeletedRecipes({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const list = useDeletedRecipes(open)
  const restore = useRestoreRecipe((r) => {
    onClose()
    nav(`/recettes/${r.id}`)
  })
  const items = list.data ?? []
  return (
    <Modal open={open} onClose={onClose} title="Recettes supprimées">
      <p className="-mt-1 mb-4 text-sm text-muted">
        Une recette supprimée reste récupérable pendant 6 mois, avec sa photo et ses repas du planning.
      </p>
      <HistoryBody pending={list.isPending} empty={!items.length} emptyText="Aucune recette supprimée.">
        {items.map((v) => (
          <li key={v.id} className="flex items-center gap-3 rounded-2xl bg-surface-2/60 p-3">
            <RecipeImage image={v.image} name={v.name} className="size-12 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{v.name}</div>
              <div className="text-xs text-muted">
                {formatWhen(v.created_at)}
                {v.user && ` · ${v.user}`}
              </div>
            </div>
            <RestoreButton
              loading={restore.isPending && restore.variables === v.id}
              disabled={restore.isPending}
              onClick={() => restore.mutate(v.id)}
            />
          </li>
        ))}
      </HistoryBody>
    </Modal>
  )
}

export const useDeletedRecipes = (enabled = true) =>
  useQuery({
    queryKey: ['recipe-history', 'deleted'],
    queryFn: () => api<RecipeVersion[]>('/api/recipes/history/deleted'),
    enabled,
    staleTime: 0,
  })

// --- Planning --------------------------------------------------------------------

interface PlanSnapshot {
  id: number
  created_at: string
  start: string
  end: string
  reason: string
  user: string
  count: number
  meals: string[]
}

/** Sauvegardes du planning de la semaine affichée */
export function PlanHistory({
  start,
  end,
  open,
  onClose,
}: {
  start: string
  end: string
  open: boolean
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [openId, setOpenId] = useState<number | null>(null)
  const list = useQuery({
    queryKey: ['plan-history', start, end],
    queryFn: () => api<PlanSnapshot[]>(`/api/plan/history?start=${start}&end=${end}`),
    enabled: open,
    staleTime: 0,
  })
  const restore = useMutation({
    mutationFn: (id: number) => api(`/api/plan/history/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['plan'] })
      qc.invalidateQueries({ queryKey: ['plan-history'] })
      toast('Semaine restaurée. L’ancienne version reste dans l’historique.')
      onClose()
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })
  const snaps = list.data ?? []
  return (
    <Modal open={open} onClose={onClose} title="Historique de la semaine">
      <p className="-mt-1 mb-4 text-sm text-muted">
        La semaine est sauvegardée avant chaque « Compléter au hasard », et automatiquement au fil des modifications.
        Restaurer remplace les repas de la semaine ; l’état actuel reste récupérable.
      </p>
      <HistoryBody pending={list.isPending} empty={!snaps.length} emptyText="Aucune sauvegarde pour cette semaine.">
        {snaps.map((s) => {
          const expanded = openId === s.id
          return (
            <li key={s.id} className="rounded-2xl bg-surface-2/60 p-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{formatWhen(s.created_at)}</div>
                  <div className="text-xs text-muted">
                    {who(s.user, s.reason)} · {s.count ? `${s.count} repas` : 'semaine vide'}
                  </div>
                </div>
                <RestoreButton
                  loading={restore.isPending && restore.variables === s.id}
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(s.id)}
                />
              </div>
              {s.count > 0 && (
                <>
                  <button
                    onClick={() => setOpenId(expanded ? null : s.id)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                    aria-expanded={expanded}
                  >
                    <ChevronDown className={`size-3.5 transition ${expanded ? 'rotate-180' : ''}`} />
                    {expanded ? 'Masquer' : 'Voir les repas'}
                  </button>
                  {expanded && (
                    <ul className="mt-2 rounded-xl bg-surface p-3 text-sm text-ink/80">
                      {s.meals.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </li>
          )
        })}
      </HistoryBody>
    </Modal>
  )
}
