import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  ChefHat,
  ExternalLink,
  Flame,
  History,
  Pencil,
  ShoppingBasket,
  Star,
  Timer,
  Trash2,
  Users,
  Gauge,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { RecipeHistory } from '../components/History'
import { LeftoversToggle } from '../components/Leftovers'
import { Button, IconButton, Modal, PageLoader, RecipeImage, useToast } from '../components/ui'
import { api, type PlanEntry, type Recipe, type ShoppingItem, type ShoppingLock, type Slot } from '../lib/api'
import { patchCache, tempId, useSend } from '../lib/offline'
import { recipeQuery, shoppingLockQuery, shoppingQuery } from '../lib/queries'
import { useAppSettings } from '../lib/auth'
import { SLOT_LONG, addDays, dayShort, iso, minutes, nextMeal, parseIso } from '../lib/dates'
import { FavoriteButton, useRecipePatch } from './Recipes'
import { ChoiceOptions } from '../components/ChoicePicker'
import { difficultyLabel } from '../components/difficulty'

function PlanModal({ recipe, open, onClose }: { recipe: Recipe; open: boolean; onClose: () => void }) {
  const settings = useAppSettings()
  const slots = settings.data?.slots ?? ['lunch', 'dinner']
  const [day, setDay] = useState(iso(new Date()))
  const [slot, setSlot] = useState<Slot>(slots.includes('dinner') ? 'dinner' : slots[0])
  const qc = useQueryClient()
  const toast = useToast()
  const send = useSend()
  const groups = recipe.choices ?? []
  const [picks, setPicks] = useState<(number | undefined)[]>([])
  const [leftovers, setLeftovers] = useState(false)
  const complete = groups.every((_, i) => picks[i] !== undefined)
  function addToPlan() {
    const choices = groups.map((_, i) => picks[i] ?? 0)
    send({ path: '/api/plan', method: 'POST', json: { day, slot, recipe_id: recipe.id, choices, leftovers } }, () => {
      // ajout immédiat dans la semaine concernée (si elle est en cache)
      const id = tempId()
      const meals: PlanEntry[] = [{ id, day, slot, recipe_id: recipe.id, title: '', note: '', choices, recipe }]
      if (leftovers) {
        const n = nextMeal(day, slot, slots)
        meals.push({ ...meals[0], id: tempId(), day: n.day, slot: n.slot as Slot, leftover_of: id })
      }
      for (const [key] of qc.getQueriesData<PlanEntry[]>({ queryKey: ['plan'] })) {
        const start = String(key[1])
        const end = iso(addDays(parseIso(start), 6))
        const mine = meals.filter((m) => m.day >= start && m.day <= end)
        if (mine.length) patchCache<PlanEntry[]>(qc, key, (old) => [...old, ...mine])
      }
    })
    toast(leftovers ? 'Ajouté au menu, restes compris' : 'Ajouté au menu')
    setPicks([])
    setLeftovers(false)
    onClose()
  }
  const days = Array.from({ length: 14 }, (_, i) => addDays(new Date(), i))
  return (
    <Modal open={open} onClose={onClose} title="Ajouter au menu">
      <div className="mb-2 text-sm font-medium">Quel jour ?</div>
      <div className="mb-5 grid grid-cols-7 gap-1.5">
        {days.map((d) => (
          <button
            key={iso(d)}
            onClick={() => setDay(iso(d))}
            className={clsx(
              'flex flex-col items-center rounded-2xl py-2 transition',
              day === iso(d) ? 'bg-ink text-bg' : 'bg-surface-2 hover:bg-line',
            )}
          >
            <span className="text-[10px] font-medium uppercase opacity-70">{dayShort(d)}</span>
            <span className="text-lg font-semibold">{d.getDate()}</span>
          </button>
        ))}
      </div>
      <div className="mb-2 text-sm font-medium">Pour quel repas ?</div>
      <div className="mb-6 flex flex-wrap gap-2">
        {slots.map((s) => (
          <button
            key={s}
            onClick={() => setSlot(s)}
            className={clsx(
              'h-10 rounded-full px-4 text-sm font-medium transition',
              slot === s ? 'bg-ink text-bg' : 'bg-surface-2 hover:bg-line',
            )}
          >
            {SLOT_LONG[s]}
          </button>
        ))}
      </div>
      {groups.map((g, gi) => (
        <div key={gi} className="mb-6">
          <div className="mb-2 text-sm font-medium">{g.label || 'Au choix'} ?</div>
          <ChoiceOptions
            group={g}
            value={picks[gi]}
            onChange={(i) => setPicks((p) => groups.map((_, k) => (k === gi ? i : p[k])))}
          />
        </div>
      ))}
      <div className="mb-5">
        <LeftoversToggle day={day} slot={slot} slots={slots} checked={leftovers} onChange={setLeftovers} />
      </div>
      <Button size="lg" className="w-full" onClick={addToPlan} disabled={!complete}>
        <CalendarPlus className="size-4" /> Ajouter
      </Button>
    </Modal>
  )
}

function Stars({ recipe }: { recipe: Recipe }) {
  const patch = useRecipePatch()
  return (
    <div className="flex" aria-label="Note">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          onClick={() => patch(recipe.id, { rating: recipe.rating === n ? 0 : n })}
          className="p-0.5"
          aria-label={`${n} étoiles`}
        >
          <Star
            className={clsx('size-5 transition', n <= recipe.rating ? 'fill-amber-400 text-amber-400' : 'text-line')}
          />
        </button>
      ))}
    </div>
  )
}

export default function RecipeDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const r = useQuery(recipeQuery(id!))
  const send = useSend()
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [doneSteps, setDoneSteps] = useState<Set<number>>(new Set())
  const [planOpen, setPlanOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [cookMode, setCookMode] = useState(false)

  // Mode cuisine : l'écran reste allumé
  useEffect(() => {
    if (!cookMode || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    navigator.wakeLock
      .request('screen')
      .then((l) => (lock = l))
      .catch(() => {})
    return () => {
      lock?.release()
    }
  }, [cookMode])

  const del = useMutation({
    mutationFn: () => api(`/api/recipes/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recipes'] })
      toast('Recette supprimée : récupérable dans « Recettes supprimées »')
      nav('/recettes')
    },
  })
  function toShopping(items: string[]) {
    if (qc.getQueryData<ShoppingLock>(shoppingLockQuery.queryKey)?.locked)
      return toast('La liste de courses est bloquée : débloquez-la dans Courses pour y ajouter des articles.', 'error')
    for (const text of items)
      send({ path: '/api/shopping', method: 'POST', json: { text, source: r.data!.name } }, () =>
        patchCache<ShoppingItem[]>(qc, shoppingQuery.queryKey, (old) => [
          ...old,
          { id: tempId(), text, checked: false, source: r.data!.name, store_id: null },
        ]),
      )
    toast(`${items.length} ingrédient${items.length > 1 ? 's' : ''} ajouté${items.length > 1 ? 's' : ''} aux courses`)
  }

  if (r.isLoading) return <PageLoader />
  if (!r.data) return <div className="py-20 text-center text-muted">Recette introuvable.</div>
  const recipe = r.data
  const toggle = (set: Set<number>, i: number, fn: (s: Set<number>) => void) => {
    const n = new Set(set)
    if (n.has(i)) n.delete(i)
    else n.add(i)
    fn(n)
  }
  const meta = [
    { icon: Timer, label: 'Préparation', v: minutes(recipe.prep_time) },
    { icon: Flame, label: 'Cuisson', v: minutes(recipe.cook_time) },
    { icon: ChefHat, label: 'Total', v: minutes(recipe.total_time) },
    { icon: Users, label: 'Portions', v: recipe.servings },
    { icon: Gauge, label: 'Difficulté', v: difficultyLabel(recipe.difficulty) },
  ].filter((m) => m.v)
  const selection = checked.size ? recipe.ingredients.filter((_, i) => checked.has(i)) : recipe.ingredients

  return (
    <article className="animate-pop">
      <div className="mb-4 flex items-center justify-between">
        <IconButton label="Retour" onClick={() => (history.length > 1 ? nav(-1) : nav('/recettes'))} className="-ml-2">
          <ArrowLeft className="size-5" />
        </IconButton>
        <div className="flex gap-1">
          <Link to={`/recettes/${recipe.id}/modifier`}>
            <IconButton label="Modifier">
              <Pencil className="size-[18px]" />
            </IconButton>
          </Link>
          <IconButton label="Historique" onClick={() => setShowHistory(true)}>
            <History className="size-[18px]" />
          </IconButton>
          <IconButton label="Supprimer" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="size-[18px]" />
          </IconButton>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr] lg:gap-10">
        <div className="relative">
          <RecipeImage
            image={recipe.image}
            name={recipe.name}
            className="aspect-[4/3] w-full rounded-[32px] shadow-soft lg:aspect-[5/4]"
          />
          <FavoriteButton recipe={recipe} className="absolute top-4 right-4" />
        </div>
        <div className="flex flex-col">
          {recipe.tags.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {recipe.tags.map((t) => (
                <Link
                  key={t}
                  to={`/recettes?tag=${encodeURIComponent(t)}`}
                  className="rounded-full bg-sage-soft px-3 py-1 text-xs font-medium text-sage"
                >
                  {t}
                </Link>
              ))}
            </div>
          )}
          <h1 className="font-display text-[34px] leading-[1.1] font-semibold text-balance sm:text-5xl">
            {recipe.name}
          </h1>
          <div className="mt-3">
            <Stars recipe={recipe} />
          </div>
          {recipe.description && <p className="mt-4 leading-relaxed text-muted">{recipe.description}</p>}

          {meta.length > 0 && (
            <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {meta.map(({ icon: Icon, label, v }) => (
                <div key={label} className="rounded-2xl bg-surface p-3 shadow-soft">
                  <Icon className="mb-2 size-4.5 text-accent" />
                  <div className="text-xs text-muted">{label}</div>
                  <div className="font-semibold">{v}</div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2 lg:mt-auto lg:pt-6">
            <Button size="lg" onClick={() => setPlanOpen(true)} className="flex-1 sm:flex-none">
              <CalendarPlus className="size-4" /> Ajouter au menu
            </Button>
            <Button
              size="lg"
              variant={cookMode ? 'primary' : 'secondary'}
              onClick={() => setCookMode(!cookMode)}
              className="flex-1 sm:flex-none"
            >
              <ChefHat className="size-4" /> {cookMode ? 'Quitter le mode cuisine' : 'Mode cuisine'}
            </Button>
          </div>
          {recipe.source_url && (
            <a
              href={recipe.source_url}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
            >
              <ExternalLink className="size-3.5" /> {new URL(recipe.source_url).hostname.replace('www.', '')}
            </a>
          )}
        </div>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(280px,1fr)_2fr] lg:gap-12">
        <section>
          <div className="lg:sticky lg:top-8">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold">Ingrédients</h2>
              <Button variant="ghost" size="sm" onClick={() => toShopping(selection)} title="Ajouter aux courses">
                <ShoppingBasket className="size-4" /> {checked.size ? `(${checked.size})` : 'Tout'}
              </Button>
            </div>
            <ul className="rounded-[24px] bg-surface p-2 shadow-soft">
              {recipe.ingredients.map((ing, i) => (
                <li key={i}>
                  <button
                    onClick={() => toggle(checked, i, setChecked)}
                    className={clsx(
                      'flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-surface-2',
                      cookMode && 'py-3.5 text-lg',
                    )}
                  >
                    <span
                      className={clsx(
                        'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border-2 transition',
                        checked.has(i) ? 'border-sage bg-sage text-white' : 'border-line',
                      )}
                    >
                      {checked.has(i) && <Check className="size-3.5" strokeWidth={3} />}
                    </span>
                    <span className={clsx(checked.has(i) && 'text-muted line-through')}>{ing}</span>
                  </button>
                </li>
              ))}
            </ul>
            {recipe.choices?.map((g, gi) => (
              <div key={gi} className="mt-4 rounded-[24px] bg-surface p-4 shadow-soft">
                <div className="mb-2 text-sm font-semibold text-accent">{g.label || 'Au choix'} · au choix</div>
                <div className="flex flex-col gap-3">
                  {g.options.map((o, oi) => (
                    <div key={oi}>
                      <div className={clsx('font-medium', cookMode && 'text-lg')}>
                        {oi > 0 && <span className="mr-1.5 text-sm font-normal text-muted">ou</span>}
                        {o.name}
                      </div>
                      {o.ingredients.length > 0 && (
                        <ul className={clsx('mt-0.5 text-sm text-muted', cookMode && 'text-base')}>
                          {o.ingredients.map((x, xi) => (
                            <li key={xi}>• {x}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="font-display mb-4 text-2xl font-semibold">Préparation</h2>
          <ol className="flex flex-col gap-3">
            {recipe.instructions.map((step, i) => (
              <li key={i}>
                <button
                  onClick={() => toggle(doneSteps, i, setDoneSteps)}
                  className={clsx(
                    'flex w-full gap-4 rounded-[24px] bg-surface p-4 text-left shadow-soft transition sm:p-5',
                    doneSteps.has(i) && 'opacity-50',
                  )}
                >
                  <span
                    className={clsx(
                      'font-display flex size-9 shrink-0 items-center justify-center rounded-full text-lg font-semibold transition',
                      doneSteps.has(i) ? 'bg-sage text-white' : 'bg-accent-soft text-accent',
                    )}
                  >
                    {doneSteps.has(i) ? <Check className="size-4.5" strokeWidth={3} /> : i + 1}
                  </span>
                  <p className={clsx('pt-1 leading-relaxed', cookMode && 'text-xl leading-relaxed')}>{step}</p>
                </button>
              </li>
            ))}
          </ol>
          {recipe.notes && (
            <div className="mt-6 rounded-[24px] bg-sage-soft p-5">
              <div className="mb-1 text-sm font-semibold text-sage">Notes</div>
              <p className="leading-relaxed whitespace-pre-line">{recipe.notes}</p>
            </div>
          )}
        </section>
      </div>

      <PlanModal recipe={recipe} open={planOpen} onClose={() => setPlanOpen(false)} />
      <RecipeHistory recipeId={recipe.id} open={showHistory} onClose={() => setShowHistory(false)} />
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Supprimer cette recette ?">
        <p className="mb-6 text-muted">
          « {recipe.name} » sera supprimée. Vous pourrez la récupérer pendant 6 mois depuis « Recettes supprimées », en
          bas de la liste des recettes.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="lg" onClick={() => setConfirmDelete(false)}>
            Annuler
          </Button>
          <Button size="lg" className="!bg-red-600" onClick={() => del.mutate()} loading={del.isPending}>
            Supprimer
          </Button>
        </div>
      </Modal>
    </article>
  )
}
