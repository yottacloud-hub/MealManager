import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { BookOpen, Check, CheckSquare, Download, Heart, Plus, Search, Timer, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BulkActions } from '../components/BulkActions'
import { PageHeader } from '../components/Layout'
import { DIFFICULTIES, DifficultyBadge, DifficultyBars } from '../components/difficulty'
import { DeletedRecipes, useDeletedRecipes } from '../components/History'
import { Button, Chip, EmptyState, Input, PageLoader, RecipeImage } from '../components/ui'
import type { Recipe, RecipeSummary } from '../lib/api'
import { patchCache, useSend } from '../lib/offline'
import { recipesQuery } from '../lib/queries'
import { minutes } from '../lib/dates'

/** Met à jour une recette dans tous les caches (liste + détail) */
export function useRecipePatch() {
  const qc = useQueryClient()
  const send = useSend()
  return (id: number, patch: Partial<Pick<RecipeSummary, 'favorite' | 'rating'>>) =>
    send({ path: `/api/recipes/${id}`, method: 'PATCH', json: patch }, () => {
      patchCache<RecipeSummary[]>(qc, recipesQuery.queryKey, (old) =>
        old.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      )
      patchCache<RecipeSummary>(qc, ['recipe', String(id)], (old) => ({ ...old, ...patch }))
    })
}

export function FavoriteButton({ recipe, className }: { recipe: RecipeSummary; className?: string }) {
  const patch = useRecipePatch()
  return (
    <button
      aria-label={recipe.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        patch(recipe.id, { favorite: !recipe.favorite })
      }}
      className={clsx(
        'flex size-10 items-center justify-center rounded-full backdrop-blur-md transition active:scale-90',
        recipe.favorite ? 'bg-white text-accent' : 'bg-black/25 text-white hover:bg-black/35',
        className,
      )}
    >
      <Heart className={clsx('size-5', recipe.favorite && 'fill-current')} />
    </button>
  )
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

export default function Recipes() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const tag = params.get('tag') ?? ''
  const fav = params.get('fav') === '1'
  const diff = Number(params.get('diff') || 0)
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }

  const qc = useQueryClient()
  const all = useQuery(recipesQuery)
  const deleted = useDeletedRecipes()
  const [showDeleted, setShowDeleted] = useState(false)
  // sélection multiple pour classer plusieurs recettes d'un coup
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const togglePick = (id: number) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const stopSelecting = () => {
    setSelecting(false)
    setPicked(new Set())
  }
  // Filtrage sur l'appareil (instantané, et fonctionne hors ligne). Les ingrédients
  // sont pris dans les recettes complètes déjà en cache.
  const list = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean)
    return (all.data ?? []).filter((r) => {
      if (fav && !r.favorite) return false
      if (diff && r.difficulty !== diff) return false
      if (tag && !r.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return false
      if (!words.length) return true
      const full = qc.getQueryData<Recipe>(['recipe', String(r.id)])
      const hay = norm([r.name, r.description, r.tags.join(' '), full?.ingredients.join(' ') ?? ''].join(' '))
      return words.every((w) => hay.includes(w))
    })
  }, [all.data, q, tag, fav, diff, qc])
  const tags = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of all.data ?? []) for (const t of r.tags) if (!m.has(t.toLowerCase())) m.set(t.toLowerCase(), t)
    return [...m.values()].sort((a, b) => a.localeCompare(b, 'fr'))
  }, [all.data])
  const recipes = { isLoading: all.isLoading, data: all.data ? list : undefined }

  return (
    <>
      <PageHeader
        subtitle={recipes.data ? `${recipes.data.length} recette${recipes.data.length > 1 ? 's' : ''}` : ' '}
        title="Recettes"
        actions={
          selecting ? (
            <>
              <Button
                variant="secondary"
                onClick={() =>
                  setPicked(list.every((r) => picked.has(r.id)) ? new Set() : new Set(list.map((r) => r.id)))
                }
              >
                {list.length && list.every((r) => picked.has(r.id)) ? 'Tout désélectionner' : 'Tout sélectionner'}
              </Button>
              <Button onClick={stopSelecting}>Terminé</Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                onClick={() => setSelecting(true)}
                disabled={!all.data?.length}
                aria-label="Sélectionner des recettes"
                title="Sélectionner des recettes"
              >
                <CheckSquare className="size-4" /> <span className="hidden sm:inline">Sélectionner</span>
              </Button>
              <Link to="/recettes/nouvelle">
                <Button variant="secondary">
                  <Plus className="size-4" /> Nouvelle
                </Button>
              </Link>
              <Link to="/recettes/importer">
                <Button>
                  <Download className="size-4" /> Importer
                </Button>
              </Link>
            </>
          )
        }
      />

      <div className="relative mb-4">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" />
        <Input
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setParam('q', e.target.value)
          }}
          placeholder="Chercher un plat, un ingrédient…"
          className="h-12 pl-12 shadow-soft"
          type="search"
        />
      </div>

      <div className="scrollbar-none -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <Chip active={fav} onClick={() => setParam('fav', fav ? '' : '1')}>
          <Heart className={clsx('size-4', fav && 'fill-current')} /> Favoris
        </Chip>
        <Chip active={!tag && !fav && !diff} onClick={() => setParams({}, { replace: true })}>
          Toutes
        </Chip>
        {DIFFICULTIES.map((d) => (
          <Chip
            key={d.value}
            active={diff === d.value}
            onClick={() => setParam('diff', diff === d.value ? '' : String(d.value))}
          >
            <DifficultyBars value={d.value} /> {d.label}
          </Chip>
        ))}
        {tags.map((t) => (
          <Chip key={t} active={tag === t} onClick={() => setParam('tag', tag === t ? '' : t)}>
            {t}
          </Chip>
        ))}
      </div>

      {recipes.isLoading ? (
        <PageLoader />
      ) : !recipes.data?.length ? (
        q || tag || fav ? (
          <EmptyState icon={<Search className="size-6" />} title="Rien trouvé">
            Essayez un autre mot ou retirez les filtres.
          </EmptyState>
        ) : (
          <EmptyState
            icon={<BookOpen className="size-6" />}
            title="Votre carnet est vide"
            action={
              <Link to="/recettes/importer">
                <Button>
                  <Download className="size-4" /> Importer ma première recette
                </Button>
              </Link>
            }
          >
            Collez le lien d’une recette (Marmiton, 750g, Cuisine AZ, Ricardo…) et elle sera ajoutée automatiquement.
          </EmptyState>
        )
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
          {recipes.data.map((r, i) => (
            <Link
              key={r.id}
              to={`/recettes/${r.id}`}
              onClick={(e) => {
                if (!selecting) return
                e.preventDefault()
                togglePick(r.id)
              }}
              aria-pressed={selecting ? picked.has(r.id) : undefined}
              style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
              className={clsx(
                'group animate-pop relative flex flex-col overflow-hidden rounded-[24px] bg-surface shadow-soft transition hover:-translate-y-0.5 hover:shadow-lg',
                selecting && picked.has(r.id) && 'outline-4 outline-offset-2 outline-accent',
              )}
            >
              {selecting && (
                <span
                  className={clsx(
                    'absolute top-2.5 left-2.5 z-10 flex size-8 items-center justify-center rounded-full border-2 transition',
                    picked.has(r.id)
                      ? 'border-accent bg-accent text-white'
                      : 'border-white bg-black/20 backdrop-blur-md',
                  )}
                >
                  {picked.has(r.id) && <Check className="size-4.5" strokeWidth={3} />}
                </span>
              )}
              <div className="relative aspect-[4/3] overflow-hidden">
                <RecipeImage
                  image={r.image}
                  name={r.name}
                  className="size-full transition duration-500 group-hover:scale-[1.04]"
                />
                {!selecting && <FavoriteButton recipe={r} className="absolute top-2.5 right-2.5 size-9" />}
              </div>
              <div className="flex flex-1 flex-col p-3.5 sm:p-4">
                <h3 className="font-display line-clamp-2 text-[17px] leading-snug font-semibold sm:text-lg">
                  {r.name}
                </h3>
                <div className="mt-auto flex items-center gap-2 pt-2 text-xs text-muted">
                  {r.total_time ? (
                    <span className="inline-flex items-center gap-1">
                      <Timer className="size-3.5" /> {minutes(r.total_time)}
                    </span>
                  ) : null}
                  <DifficultyBadge value={r.difficulty} />
                  {r.tags[0] && !r.difficulty && (
                    <span className="truncate rounded-full bg-surface-2 px-2 py-0.5">{r.tags[0]}</span>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
      {!selecting && !!deleted.data?.length && (
        <div className="mt-8 flex justify-center">
          <button
            onClick={() => setShowDeleted(true)}
            className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Trash2 className="size-4" /> Recettes supprimées ({deleted.data.length})
          </button>
        </div>
      )}
      <DeletedRecipes open={showDeleted} onClose={() => setShowDeleted(false)} />
      {selecting && (
        <>
          <div className="h-36" />
          <BulkActions
            selected={(all.data ?? []).filter((r) => picked.has(r.id))}
            onDeleted={() => setPicked(new Set())}
          />
        </>
      )}
    </>
  )
}
