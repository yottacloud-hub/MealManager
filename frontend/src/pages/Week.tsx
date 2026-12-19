import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { patchCache, tempId, useSend } from '../lib/offline'
import { cachedRecipe, planQuery } from '../lib/queries'
import clsx from 'clsx'
import {
  ArrowRightLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  History,
  Plus,
  ShoppingBasket,
  Shuffle,
  Timer,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react'
import { useEffect, useState, type DragEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PageHeader } from '../components/Layout'
import { ChoiceOptions, ChoicePicker, entryChoices } from '../components/ChoicePicker'
import RecipePicker from '../components/RecipePicker'
import { AutofillModal, type AutofillOptions } from '../components/AutofillModal'
import { PlanHistory } from '../components/History'
import { LeftoversBadge, LeftoversToggle } from '../components/Leftovers'
import { Button, IconButton, Modal, PageLoader, RecipeImage, useToast } from '../components/ui'
import { api, type PlanEntry, type RecipeSummary, type Slot } from '../lib/api'
import { useAppSettings } from '../lib/auth'
import {
  SLOT_LABEL,
  SLOT_LONG,
  addDays,
  dayName,
  iso,
  longDate,
  minutes,
  monthShort,
  nextMeal,
  parseIso,
  relativeWeek,
  startOfWeek,
  weekTitle,
} from '../lib/dates'

type Target = { day: string; slot: Slot; replace?: PlanEntry }

export default function Week() {
  const settings = useAppSettings()
  const weekStart = settings.data?.week_start ?? 0
  const slots = settings.data?.slots ?? ['lunch', 'dinner']
  const [offset, setOffset] = useState(0)
  const start = addDays(startOfWeek(new Date(), weekStart), offset * 7)
  const end = addDays(start, 6)
  const range = { start: iso(start), end: iso(end) }
  const qc = useQueryClient()
  const toast = useToast()
  const nav = useNavigate()
  const key = planQuery(start).queryKey
  const plan = useQuery(planQuery(start))
  const refresh = () => qc.invalidateQueries({ queryKey: ['plan'] })
  const send = useSend()

  const [target, setTarget] = useState<Target | null>(null)
  const [sheet, setSheet] = useState<PlanEntry | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  // recette « au choix » en attente : on demande l'option avant de l'ajouter
  const [choosing, setChoosing] = useState<{ target: Target; recipe: RecipeSummary } | null>(null)
  // « il y en aura assez pour le soir » au moment d'ajouter un plat
  const [withLeftovers, setWithLeftovers] = useState(false)
  useEffect(() => {
    if (target) setWithLeftovers(false) // chaque ajout repart décoché
  }, [target])

  // Modifications du menu : affichées tout de suite, envoyées via la file (hors ligne compris)
  const update = (fn: (old: PlanEntry[]) => PlanEntry[]) => patchCache<PlanEntry[]>(qc, key, fn)
  function add(v: { recipe_id?: number; title?: string }) {
    if (!target) return
    const recipe = v.recipe_id ? cachedRecipe(qc, v.recipe_id) : null
    if (recipe?.choices?.length) setChoosing({ target, recipe })
    else commit(target, v, [])
  }
  function commit(t: Target, v: { recipe_id?: number; title?: string }, choices: number[]) {
    const recipe = v.recipe_id ? cachedRecipe(qc, v.recipe_id) : null
    const fields = { recipe_id: v.recipe_id ?? null, title: v.title ?? '', choices }
    const leftovers = withLeftovers && !t.replace
    setWithLeftovers(false)
    if (t.replace) {
      const id = t.replace.id
      send({ path: `/api/plan/${id}`, method: 'PATCH', json: fields }, () =>
        update((old) => old.map((e) => (e.id === id ? { ...e, ...fields, recipe } : e))),
      )
    } else {
      const { day, slot } = t
      send({ path: '/api/plan', method: 'POST', json: { day, slot, ...fields, leftovers } }, () =>
        update((old) => {
          const id = tempId()
          const out = [...old, { id, day, slot, note: '', recipe, ...fields }]
          if (leftovers) {
            const n = nextMeal(day, slot, slots)
            out.push({ id: tempId(), day: n.day, slot: n.slot as Slot, note: '', recipe, ...fields, leftover_of: id })
          }
          return out
        }),
      )
    }
  }
  const setChoice = (e: PlanEntry, group: number, option: number) => {
    const choices = (e.recipe?.choices ?? []).map((_, i) => (i === group ? option : (e.choices?.[i] ?? 0)))
    send({ path: `/api/plan/${e.id}`, method: 'PATCH', json: { choices } }, () =>
      update((old) => old.map((x) => (x.id === e.id ? { ...x, choices } : x))),
    )
    setSheet((s) => (s && s.id === e.id ? { ...s, choices } : s))
  }
  // ajoute ou retire les restes au repas suivant d'un plat déjà prévu
  const setLeftovers = (e: PlanEntry, on: boolean) =>
    send({ path: `/api/plan/${e.id}`, method: 'PATCH', json: { leftovers: on } }, () =>
      update((old) => {
        const rest = old.filter((x) => x.leftover_of !== e.id)
        if (!on) return rest
        const n = nextMeal(e.day, e.slot, slots)
        return [...rest, { ...e, id: tempId(), day: n.day, slot: n.slot as Slot, leftover_of: e.id }]
      }),
    )
  const remove = (id: number) =>
    send({ path: `/api/plan/${id}`, method: 'DELETE' }, () => update((old) => old.filter((e) => e.id !== id)))
  const move = (v: { id: number; day: string; slot: Slot }) =>
    send({ path: `/api/plan/${v.id}`, method: 'PATCH', json: { day: v.day, slot: v.slot } }, () =>
      update((old) => old.map((e) => (e.id === v.id ? { ...e, day: v.day, slot: v.slot } : e))),
    )

  const [autofillOpen, setAutofillOpen] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const autofill = useMutation({
    mutationFn: (o: AutofillOptions) =>
      api('/api/plan/autofill', {
        method: 'POST',
        // les trois niveaux cochés = aucun filtre (recettes sans difficulté comprises)
        json: { ...range, ...o, difficulties: o.difficulties.length === 3 ? null : o.difficulties },
      }),
    onSuccess: () => {
      refresh()
      setAutofillOpen(false)
      toast('Semaine complétée, bon appétit !')
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })
  const shopping = useMutation({
    mutationFn: () => api('/api/plan/shopping', { method: 'POST', json: range }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shopping'] })
      toast('Ingrédients ajoutés à la liste de courses')
      nav('/courses')
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })

  const today = iso(new Date())
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const entries = plan.data ?? []
  const planned = entries.length
  const totalSlots = 7 * slots.length

  function onDrop(e: DragEvent, day: string, slot: Slot) {
    e.preventDefault()
    setDragOver(null)
    const id = Number(e.dataTransfer.getData('text/meal'))
    const entry = entries.find((x) => x.id === id)
    if (entry && entry.id > 0 && (entry.day !== day || entry.slot !== slot)) move({ id, day, slot })
  }

  return (
    <>
      <PageHeader
        subtitle={relativeWeek(start, weekStart)}
        title={<span className="capitalize-first">{weekTitle(start)}</span>}
        actions={
          <>
            <div className="flex items-center rounded-full border border-line bg-surface p-1 shadow-soft">
              <IconButton label="Semaine précédente" onClick={() => setOffset(offset - 1)} className="size-8">
                <ChevronLeft className="size-5" />
              </IconButton>
              <button
                onClick={() => setOffset(0)}
                className={clsx(
                  'h-8 rounded-full px-3 text-sm font-medium transition',
                  offset === 0 ? 'text-muted' : 'text-accent hover:bg-accent-soft',
                )}
              >
                Aujourd’hui
              </button>
              <IconButton label="Semaine suivante" onClick={() => setOffset(offset + 1)} className="size-8">
                <ChevronRight className="size-5" />
              </IconButton>
            </div>
          </>
        }
      />

      {/* Barre de progression + actions */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex min-w-48 flex-1 items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-sage transition-all duration-500"
              style={{ width: `${Math.min(100, (planned / totalSlots) * 100)}%` }}
            />
          </div>
          <span className="shrink-0 text-sm text-muted">
            {planned}/{totalSlots} repas prévus
          </span>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => setShowHistory(true)} aria-label="Historique de la semaine">
            <History className="size-4" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setAutofillOpen(true)}>
            <Shuffle className="size-4" /> Compléter au hasard
          </Button>
          <Button
            variant="soft"
            size="sm"
            onClick={() => shopping.mutate()}
            loading={shopping.isPending}
            disabled={!entries.some((e) => e.recipe)}
          >
            <ShoppingBasket className="size-4" /> Faire la liste
          </Button>
        </div>
      </div>

      {plan.isLoading ? (
        <PageLoader />
      ) : (
        <div className="flex flex-col gap-3">
          {days.map((d, i) => {
            const day = iso(d)
            const isToday = day === today
            const isPast = day < today
            return (
              <section
                key={day}
                style={{ animationDelay: `${i * 30}ms` }}
                className={clsx(
                  'animate-pop flex flex-col gap-3 rounded-[28px] bg-surface p-3 shadow-soft sm:flex-row sm:p-4',
                  isToday && 'ring-2 ring-accent/70',
                  isPast && 'opacity-70',
                )}
              >
                <div className="flex items-center gap-3 px-1 sm:w-28 sm:shrink-0 sm:flex-col sm:items-start sm:justify-center sm:gap-0 sm:px-2">
                  <div
                    className={clsx(
                      'font-display text-3xl leading-none font-semibold sm:text-4xl',
                      isToday && 'text-accent',
                    )}
                  >
                    {d.getDate()}
                  </div>
                  <div className="leading-tight">
                    <div className="font-medium capitalize">{dayName(d)}</div>
                    <div className="text-xs text-muted">{isToday ? 'Aujourd’hui' : monthShort(d)}</div>
                  </div>
                </div>
                <div
                  className={clsx(
                    'grid flex-1 gap-2 sm:gap-3',
                    slots.length === 1 && 'grid-cols-1',
                    slots.length === 2 && 'grid-cols-1 sm:grid-cols-2',
                    slots.length === 3 && 'grid-cols-1 sm:grid-cols-3',
                    slots.length >= 4 && 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4',
                  )}
                >
                  {slots.map((slot) => {
                    const items = entries.filter((e) => e.day === day && e.slot === slot)
                    const cellKey = `${day}:${slot}`
                    return (
                      <div
                        key={slot}
                        onDragOver={(e) => {
                          e.preventDefault()
                          setDragOver(cellKey)
                        }}
                        onDragLeave={() => setDragOver(null)}
                        onDrop={(e) => onDrop(e, day, slot)}
                        className={clsx(
                          'flex min-w-0 flex-col gap-1.5 rounded-[20px] transition',
                          dragOver === cellKey && 'bg-accent-soft ring-2 ring-accent/40',
                        )}
                      >
                        <div className="flex items-center justify-between px-1 text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">
                          {SLOT_LABEL[slot]}
                          {items.length > 0 && (
                            <button
                              onClick={() => setTarget({ day, slot })}
                              className="rounded-full p-0.5 text-muted hover:bg-surface-2 hover:text-ink"
                              aria-label={`Ajouter un plat (${SLOT_LONG[slot]})`}
                            >
                              <Plus className="size-4" />
                            </button>
                          )}
                        </div>
                        {items.length === 0 ? (
                          <button
                            onClick={() => setTarget({ day, slot })}
                            className="flex h-[72px] items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-line text-sm font-medium text-muted transition hover:border-accent/50 hover:bg-accent-soft/40 hover:text-accent active:scale-[0.99]"
                          >
                            <Plus className="size-4" /> Ajouter
                          </button>
                        ) : (
                          items.map((e) => (
                            <button
                              key={e.id}
                              draggable={e.id > 0}
                              disabled={e.id < 0}
                              onDragStart={(ev) => ev.dataTransfer.setData('text/meal', String(e.id))}
                              onClick={() => setSheet(e)}
                              className="group flex h-[72px] disabled:opacity-60 items-center gap-3 rounded-[20px] bg-surface-2/70 p-2 text-left transition hover:bg-surface-2 active:scale-[0.99]"
                            >
                              {e.recipe ? (
                                <RecipeImage
                                  image={e.recipe.image}
                                  name={e.recipe.name}
                                  className="size-14 shrink-0 rounded-2xl"
                                />
                              ) : (
                                <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-sage-soft text-sage">
                                  <UtensilsCrossed className="size-5" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="line-clamp-2 leading-snug font-medium">{e.recipe?.name ?? e.title}</div>
                                {entryChoices(e).length > 0 && (
                                  <div className="truncate text-xs font-medium text-accent">
                                    avec {entryChoices(e).join(', ').toLowerCase()}
                                  </div>
                                )}
                                {e.leftover_of ? (
                                  <div className="mt-0.5">
                                    <LeftoversBadge />
                                  </div>
                                ) : e.recipe?.total_time ? (
                                  <div className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted">
                                    <Timer className="size-3.5" /> {minutes(e.recipe.total_time)}
                                  </div>
                                ) : null}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}

      <RecipePicker
        open={!!target}
        onClose={() => setTarget(null)}
        title={target ? `${SLOT_LONG[target.slot]} · ${longDate(parseIso(target.day))}` : ''}
        onPick={add}
        options={
          target && !target.replace ? (
            <LeftoversToggle
              day={target.day}
              slot={target.slot}
              slots={slots}
              checked={withLeftovers}
              onChange={setWithLeftovers}
            />
          ) : undefined
        }
      />

      <PlanHistory
        start={iso(start)}
        end={iso(addDays(start, 6))}
        open={showHistory}
        onClose={() => setShowHistory(false)}
      />
      <AutofillModal
        open={autofillOpen}
        onClose={() => setAutofillOpen(false)}
        onRun={(o) => autofill.mutate(o)}
        loading={autofill.isPending}
      />

      {choosing && (
        <ChoicePicker
          recipeName={choosing.recipe.name}
          groups={choosing.recipe.choices ?? []}
          onClose={() => setChoosing(null)}
          onPick={(choices) => {
            commit(choosing.target, { recipe_id: choosing.recipe.id }, choices)
            setChoosing(null)
          }}
        />
      )}

      <Modal
        open={!!sheet}
        onClose={() => setSheet(null)}
        title={sheet ? SLOT_LONG[sheet.slot] + ' · ' + longDate(parseIso(sheet.day)) : ''}
      >
        {sheet && (
          <div>
            {sheet.recipe ? (
              <RecipeImage
                image={sheet.recipe.image}
                name={sheet.recipe.name}
                className="mb-4 aspect-[16/9] w-full rounded-3xl"
              />
            ) : null}
            <div className="mb-5 font-display text-2xl font-semibold">{sheet.recipe?.name ?? sheet.title}</div>
            {sheet.leftover_of ? (
              <div className="mb-5 flex items-start gap-3 rounded-2xl bg-sage-soft/60 px-4 py-3 text-sm">
                <LeftoversBadge />
                <span className="text-ink/80">
                  {(() => {
                    const from = entries.find((x) => x.id === sheet.leftover_of)
                    return from
                      ? `Les restes du ${SLOT_LONG[from.slot].toLowerCase()} de ${dayName(parseIso(from.day))}. `
                      : 'Les restes d’un repas précédent. '
                  })()}
                  Rien à racheter : les ingrédients sont comptés avec le repas d’origine.
                </span>
              </div>
            ) : (
              sheet.id > 0 && (
                <div className="mb-5">
                  <LeftoversToggle
                    day={sheet.day}
                    slot={sheet.slot}
                    slots={slots}
                    checked={entries.some((x) => x.leftover_of === sheet.id)}
                    onChange={(on) => setLeftovers(sheet, on)}
                  />
                </div>
              )
            )}
            {sheet.recipe?.choices?.map((g, gi) => (
              <div key={gi} className="mb-5">
                <div className="mb-2 text-sm font-medium text-muted">{g.label || 'Au choix'}</div>
                <ChoiceOptions group={g} value={sheet.choices?.[gi] ?? 0} onChange={(i) => setChoice(sheet, gi, i)} />
              </div>
            ))}
            <div className="grid gap-2">
              {sheet.recipe && (
                <Link to={`/recettes/${sheet.recipe.id}`}>
                  <Button className="w-full" size="lg">
                    <BookOpen className="size-4" /> Voir la recette
                  </Button>
                </Link>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => {
                    setTarget({ day: sheet.day, slot: sheet.slot, replace: sheet })
                    setSheet(null)
                  }}
                >
                  <ArrowRightLeft className="size-4" /> Remplacer
                </Button>
                <Button
                  variant="danger"
                  size="lg"
                  onClick={() => {
                    remove(sheet.id)
                    setSheet(null)
                  }}
                >
                  <Trash2 className="size-4" /> Retirer
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
