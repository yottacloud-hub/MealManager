import { useQuery } from '@tanstack/react-query'
import { Heart, Search, Timer } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { recipesQuery } from '../lib/queries'
import { minutes } from '../lib/dates'
import { Button, Input, Modal, RecipeImage, Spinner } from './ui'

const QUICK = ['Restes', 'Pizza maison', 'Resto', 'Apéro dînatoire', 'Soupe & fromage', 'Croque-monsieur']

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

export default function RecipePicker({
  open,
  onClose,
  title,
  onPick,
  options,
}: {
  open: boolean
  onClose: () => void
  title: string
  onPick: (v: { recipe_id?: number; title?: string }) => void
  options?: ReactNode // réglages de l'ajout (ex. « assez pour le soir »)
}) {
  const [q, setQ] = useState('')
  const [free, setFree] = useState('')
  const recipes = useQuery({ ...recipesQuery, enabled: open })
  const list = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean)
    return (recipes.data ?? [])
      .filter((r) => {
        const hay = norm(r.name + ' ' + r.tags.join(' '))
        return words.every((w) => hay.includes(w))
      })
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'fr'))
  }, [recipes.data, q])

  const close = () => {
    setQ('')
    setFree('')
    onClose()
  }

  return (
    <Modal open={open} onClose={close} title={title} wide>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-muted" />
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Chercher une recette…"
          className="pl-11"
        />
      </div>
      {options && <div className="mb-4">{options}</div>}

      {recipes.isLoading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-2xl bg-surface-2 px-4 py-6 text-center text-sm text-muted">
          {recipes.data?.length ? (
            'Aucune recette ne correspond.'
          ) : (
            <>
              Pas encore de recettes.{' '}
              <Link to="/recettes/importer" className="font-medium text-accent underline-offset-2 hover:underline">
                Importer une recette
              </Link>
            </>
          )}
        </div>
      ) : (
        <ul className="-mx-2 flex max-h-[42dvh] flex-col overflow-y-auto">
          {list.map((r) => (
            <li key={r.id}>
              <button
                onClick={() => {
                  onPick({ recipe_id: r.id })
                  close()
                }}
                className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-surface-2 active:scale-[0.99]"
              >
                <RecipeImage image={r.image} name={r.name} className="size-14 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.name}</div>
                  <div className="mt-0.5 flex items-center gap-3 text-xs text-muted">
                    {r.total_time ? (
                      <span className="inline-flex items-center gap-1">
                        <Timer className="size-3.5" />
                        {minutes(r.total_time)}
                      </span>
                    ) : null}
                    <span className="truncate">{r.tags.slice(0, 3).join(' · ')}</span>
                  </div>
                </div>
                {r.favorite && <Heart className="size-4 shrink-0 fill-accent text-accent" />}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 border-t border-line pt-5">
        <div className="mb-2.5 text-sm font-medium">Ou simplement…</div>
        <div className="scrollbar-none -mx-6 mb-3 flex gap-2 overflow-x-auto px-6">
          {QUICK.map((t) => (
            <button
              key={t}
              onClick={() => {
                onPick({ title: t })
                close()
              }}
              className="h-9 shrink-0 rounded-full bg-sage-soft px-3.5 text-sm font-medium text-sage transition hover:brightness-95 active:scale-95"
            >
              {t}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!free.trim()) return
            onPick({ title: free.trim() })
            close()
          }}
        >
          <Input
            value={free}
            onChange={(e) => setFree(e.target.value)}
            placeholder="Texte libre : « Raclette chez mamie »"
          />
          <Button type="submit" variant="secondary" disabled={!free.trim()}>
            Ajouter
          </Button>
        </form>
      </div>
    </Modal>
  )
}
