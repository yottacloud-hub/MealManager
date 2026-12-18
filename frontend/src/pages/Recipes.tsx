import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { BookOpen, Download, Heart, Plus, Search, Timer } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/Layout'
import { Button, Chip, EmptyState, Input, PageLoader, RecipeImage } from '../components/ui'
import { api, type RecipeSummary } from '../lib/api'
import { minutes } from '../lib/dates'

export function FavoriteButton({ recipe, className }: { recipe: RecipeSummary; className?: string }) {
  const qc = useQueryClient()
  const m = useMutation({
    mutationFn: () => api(`/api/recipes/${recipe.id}`, { method: 'PATCH', json: { favorite: !recipe.favorite } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['recipes'] }).then(() => qc.invalidateQueries({ queryKey: ['recipe'] })),
  })
  return (
    <button
      aria-label={recipe.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        m.mutate()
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

export default function Recipes() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const tag = params.get('tag') ?? ''
  const fav = params.get('fav') === '1'
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }

  const recipes = useQuery({
    queryKey: ['recipes', q, tag, fav],
    queryFn: () =>
      api<RecipeSummary[]>(
        `/api/recipes?q=${encodeURIComponent(q)}&tag=${encodeURIComponent(tag)}&favorite=${fav}`,
      ),
    placeholderData: (prev) => prev,
  })
  const tags = useQuery({ queryKey: ['recipes', 'tags'], queryFn: () => api<string[]>('/api/recipes/tags') })

  return (
    <>
      <PageHeader
        subtitle={recipes.data ? `${recipes.data.length} recette${recipes.data.length > 1 ? 's' : ''}` : ' '}
        title="Recettes"
        actions={
          <>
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
        <Chip active={!tag && !fav} onClick={() => setParams({}, { replace: true })}>
          Toutes
        </Chip>
        {tags.data?.map((t) => (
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
              style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
              className="group animate-pop flex flex-col overflow-hidden rounded-[24px] bg-surface shadow-soft transition hover:-translate-y-0.5 hover:shadow-lg"
            >
              <div className="relative aspect-[4/3] overflow-hidden">
                <RecipeImage
                  image={r.image}
                  name={r.name}
                  className="size-full transition duration-500 group-hover:scale-[1.04]"
                />
                <FavoriteButton recipe={r} className="absolute top-2.5 right-2.5 size-9" />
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
                  {r.tags[0] && <span className="truncate rounded-full bg-surface-2 px-2 py-0.5">{r.tags[0]}</span>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  )
}
