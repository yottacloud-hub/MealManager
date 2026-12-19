import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, Clock, History, Lock, LockOpen, Plus, ShoppingBasket, Store as StoreIcon, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatWhen } from '../components/History'
import { PageHeader } from '../components/Layout'
import { PetReminder } from '../components/PetReminder'
import { ShoppingHistory } from '../components/ShoppingHistory'
import { StoreDot, StorePicker } from '../components/stores'
import { Button, Chip, EmptyState, Input, Modal, PageLoader, useToast } from '../components/ui'
import type { ShoppingItem, ShoppingLock, Store } from '../lib/api'
import { useAppSettings, useAuth } from '../lib/auth'
import { patchCache, tempId, useSend } from '../lib/offline'
import { shoppingLockQuery, shoppingQuery, storesQuery } from '../lib/queries'

type Filter = 'all' | 'none' | number
type Group = 'store' | 'recipe' | 'flat'

function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    const raw = localStorage.getItem(key)
    return raw === null ? initial : (JSON.parse(raw) as T)
  })
  return [v, (n: T) => (localStorage.setItem(key, JSON.stringify(n)), setV(n))]
}

/** Détail d'un article regroupé : « Quiche : 2 × 200 g · Carbo : 150 g · ajouté à la main » */
function partsDetail(parts: NonNullable<ShoppingItem['parts']>) {
  const bySource = new Map<string, Map<string, number>>()
  for (const p of parts) {
    const q = bySource.get(p.source) ?? new Map<string, number>()
    const label = p.qty || (p.source ? '' : p.text)
    q.set(label, (q.get(label) ?? 0) + 1)
    bySource.set(p.source, q)
  }
  return [...bySource]
    .map(([source, qs]) => {
      const amounts = [...qs]
        .filter(([q]) => q)
        .map(([q, n]) => (n > 1 ? `${n} × ${q}` : q))
        .join(' + ')
      const times = [...qs.values()].reduce((a, b) => a + b, 0)
      if (!source) return `ajouté à la main${amounts ? ` : ${amounts}` : ''}`
      return amounts ? `${source} : ${amounts}` : times > 1 ? `${source} ×${times}` : source
    })
    .join(' · ')
}

export default function Shopping() {
  const qc = useQueryClient()
  const send = useSend()
  const [text, setText] = useState('')
  const [filter, setFilter] = useStored<Filter>('mm.shopFilter', 'all')
  const [group, setGroup] = useStored<Group>('mm.shopGroup', 'store')
  const [confirmAll, setConfirmAll] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [picking, setPicking] = useState<ShoppingItem | null>(null)
  const [reminder, setReminder] = useState(false)
  const toast = useToast()
  const { user } = useAuth()
  const settings = useAppSettings()
  // Rafraîchissement régulier : pratique quand on fait les courses à deux
  const items = useQuery({ ...shoppingQuery, refetchInterval: 8000 })
  // Liste bloquée : on coche, mais on n'ajoute ni ne retire plus rien
  const lockQ = useQuery({ ...shoppingLockQuery, refetchInterval: 8000 })
  const locked = !!lockQ.data?.locked
  const storesQ = useQuery(storesQuery)
  const stores = storesQ.data ?? []
  const storeById = new Map(stores.map((s) => [s.id, s]))
  const key = shoppingQuery.queryKey
  const update = (fn: (old: ShoppingItem[]) => ShoppingItem[]) => patchCache<ShoppingItem[]>(qc, key, fn)

  // Filtre sur un magasin supprimé entre-temps -> retour à « Tous »
  const activeFilter: Filter = typeof filter === 'number' && !storeById.has(filter) ? 'all' : filter

  const setLock = (state: ShoppingLock) => patchCache<ShoppingLock>(qc, shoppingLockQuery.queryKey, () => state)
  function lockNow() {
    setReminder(false)
    send({ path: '/api/shopping/lock', method: 'POST' }, () =>
      setLock({ locked: true, by: user?.display_name || user?.username, at: new Date().toISOString() }),
    )
    toast('Liste bloquée')
  }
  // « As-tu pensé à Rex ? » avant de bloquer, si le rappel est activé dans les réglages
  function askLock() {
    const pets = settings.data?.pets_enabled ? settings.data.pets : []
    if (pets.length) setReminder(true)
    else lockNow()
  }
  const unlock = () => send({ path: '/api/shopping/lock', method: 'DELETE' }, () => setLock({ locked: false }))

  function add(t: string, source = '') {
    const store_id = typeof activeFilter === 'number' ? activeFilter : undefined
    const json = store_id ? { text: t, source, store_id } : { text: t, source }
    send({ path: '/api/shopping', method: 'POST', json }, () =>
      update((old) => [...old, { id: tempId(), text: t, checked: false, source, store_id: store_id ?? null }]),
    )
  }
  const toggle = (it: ShoppingItem) =>
    send({ path: `/api/shopping/${it.id}`, method: 'PATCH', json: { checked: !it.checked } }, () =>
      update((old) => old.map((x) => (x.id === it.id ? { ...x, checked: !x.checked } : x))),
    )
  const remove = (id: number) =>
    send({ path: `/api/shopping/${id}`, method: 'DELETE' }, () => update((old) => old.filter((x) => x.id !== id)))
  const setStore = (it: ShoppingItem, store_id: number | null) =>
    send({ path: `/api/shopping/${it.id}`, method: 'PATCH', json: { store_id } }, () =>
      update((old) => old.map((x) => (x.id === it.id ? { ...x, store_id } : x))),
    )
  const clear = (checkedOnly: boolean) =>
    send({ path: `/api/shopping/clear?checked_only=${checkedOnly}`, method: 'POST' }, () =>
      update((old) => (checkedOnly ? old.filter((x) => !x.checked) : [])),
    )

  const all = items.data ?? []
  const matches = (it: ShoppingItem) =>
    activeFilter === 'all' ||
    (activeFilter === 'none' ? !it.store_id || !storeById.has(it.store_id) : it.store_id === activeFilter)
  const visible = all.filter(matches)
  const todo = visible.filter((i) => !i.checked)
  const done = visible.filter((i) => i.checked)
  const countFor = (f: Filter) =>
    all.filter(
      (it) =>
        !it.checked &&
        (f === 'all' || (f === 'none' ? !it.store_id || !storeById.has(it.store_id) : it.store_id === f)),
    ).length

  // Regroupement
  const effectiveGroup: Group = activeFilter !== 'all' && group === 'store' ? 'recipe' : stores.length ? group : group === 'store' ? 'recipe' : group
  const groups: { key: string; title: string; store?: Store; items: ShoppingItem[] }[] = []
  if (effectiveGroup === 'store') {
    for (const s of stores) {
      const list = todo.filter((i) => i.store_id === s.id)
      if (list.length) groups.push({ key: `s${s.id}`, title: s.name, store: s, items: list })
    }
    const rest = todo.filter((i) => !i.store_id || !storeById.has(i.store_id))
    if (rest.length) groups.push({ key: 'none', title: 'Sans magasin', items: rest })
  } else if (effectiveGroup === 'recipe') {
    const m = new Map<string, ShoppingItem[]>()
    for (const it of todo) {
      const names = [...new Set((it.parts ?? []).map((p) => p.source).filter(Boolean))]
      const k = names.length > 1 ? 'Plusieurs recettes' : names[0] || it.source || 'Divers'
      m.set(k, [...(m.get(k) ?? []), it])
    }
    for (const [k, list] of m) groups.push({ key: k, title: k, items: list })
  } else if (todo.length) groups.push({ key: 'flat', title: '', items: todo })

  const Row = ({ it }: { it: ShoppingItem }) => {
    const store = it.store_id ? storeById.get(it.store_id) : undefined
    const pending = it.id < 0
    return (
      <li className="group flex items-center gap-1">
        <button
          disabled={pending}
          onClick={() => toggle(it)}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-2 text-left transition hover:bg-surface-2 active:scale-[0.99] disabled:active:scale-100"
        >
          <span
            className={clsx(
              'flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition',
              it.checked ? 'border-sage bg-sage text-white' : 'border-line group-hover:border-sage/60',
            )}
          >
            {it.checked && <Check className="size-3.5" strokeWidth={3} />}
            {pending && <Clock className="size-3 text-muted" />}
          </span>
          <span className="min-w-0">
            <span className={clsx('block leading-snug', it.checked && 'text-muted line-through')}>{it.text}</span>
            {(it.parts?.length ?? 0) > 1 ? (
              // article regroupé : le détail par recette
              <span className={clsx('text-xs text-muted', it.checked ? 'block' : 'line-clamp-2')}>
                {partsDetail(it.parts!)}
              </span>
            ) : (
              it.source &&
              effectiveGroup !== 'recipe' && <span className="block truncate text-xs text-muted">{it.source}</span>
            )}
          </span>
        </button>
        {!it.checked && (
          <button
            disabled={pending}
            onClick={() => setPicking(it)}
            className={clsx(
              'flex h-8 max-w-32 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition disabled:opacity-40',
              store ? 'bg-surface-2 text-ink/80 hover:bg-line' : 'border border-dashed border-line text-muted hover:border-ink/30 hover:text-ink',
            )}
            aria-label="Choisir le magasin"
          >
            {store ? <StoreDot color={store.color} /> : <StoreIcon className="size-3.5" />}
            <span className="truncate">{store ? store.name : 'Magasin'}</span>
          </button>
        )}
        {!locked && (
          <button
            disabled={pending}
            onClick={() => remove(it.id)}
            aria-label="Supprimer"
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted opacity-60 transition hover:bg-surface-2 hover:text-ink sm:opacity-0 sm:group-hover:opacity-100"
          >
            <X className="size-4" />
          </button>
        )}
      </li>
    )
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        subtitle={all.length ? `${countFor('all')} à acheter · ${all.filter((i) => i.checked).length} dans le panier` : ' '}
        title="Courses"
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => setShowHistory(true)} aria-label="Historique">
              <History className="size-4" /> <span className="hidden sm:inline">Historique</span>
            </Button>
            {all.length > 0 && !locked && (
              <Button variant="ghost" size="sm" onClick={askLock} aria-label="Bloquer la liste">
                <Lock className="size-4" /> <span className="hidden sm:inline">Bloquer</span>
              </Button>
            )}
            {all.length > 0 && !locked && (
              <Button variant="ghost" size="sm" onClick={() => setConfirmAll(true)}>
                <Trash2 className="size-4" /> Tout vider
              </Button>
            )}
          </>
        }
      />

      {stores.length > 0 && (
        <div className="scrollbar-none -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          <Chip active={activeFilter === 'all'} onClick={() => setFilter('all')}>
            Tous <span className="opacity-60">{countFor('all')}</span>
          </Chip>
          {stores.map((s) => (
            <Chip key={s.id} active={activeFilter === s.id} onClick={() => setFilter(s.id)}>
              <StoreDot color={s.color} /> {s.name} <span className="opacity-60">{countFor(s.id)}</span>
            </Chip>
          ))}
          {countFor('none') > 0 && (
            <Chip active={activeFilter === 'none'} onClick={() => setFilter('none')}>
              Sans magasin <span className="opacity-60">{countFor('none')}</span>
            </Chip>
          )}
        </div>
      )}

      {locked && (
        <div className="animate-pop mb-6 flex items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm">
          <Lock className="size-4 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">Liste bloquée{lockQ.data?.by ? ` par ${lockQ.data.by}` : ''}</div>
            <div className="text-muted">
              {lockQ.data?.at && `Depuis ${formatWhen(lockQ.data.at).replace(/^./, (c) => c.toLowerCase())}. `}
              On peut cocher, mais plus ajouter ni retirer d’articles.
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={unlock} className="shrink-0" aria-label="Débloquer la liste">
            <LockOpen className="size-4" /> Débloquer
          </Button>
        </div>
      )}

      {!locked && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim()) add(text.trim())
            setText('')
          }}
          className="mb-6 flex gap-2"
        >
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              typeof activeFilter === 'number'
                ? `Ajouter chez ${storeById.get(activeFilter)?.name}…`
                : 'Ajouter un article : lait, pain, café…'
            }
            className="h-12 shadow-soft"
            enterKeyHint="done"
          />
          <Button type="submit" size="lg" className="size-12 shrink-0 px-0!" aria-label="Ajouter" disabled={!text.trim()}>
            <Plus className="size-5 shrink-0" />
          </Button>
        </form>
      )}

      {items.isPending && !items.data ? (
        <PageLoader />
      ) : all.length === 0 ? (
        <EmptyState icon={<ShoppingBasket className="size-6" />} title="Liste vide">
          Ajoutez des articles ci-dessus, ou générez la liste depuis le menu de la semaine avec « Faire la liste ».
        </EmptyState>
      ) : (
        <>
          {stores.length === 0 && (
            <Link
              to="/reglages#magasins"
              className="mb-4 flex items-center gap-3 rounded-2xl bg-accent-soft/60 px-4 py-3 text-sm text-ink/80 transition hover:bg-accent-soft"
            >
              <StoreIcon className="size-4 shrink-0 text-accent" />
              <span className="flex-1">Classez vos courses par magasin : ajoutez vos magasins dans les réglages.</span>
            </Link>
          )}
          {todo.length > 0 && (
            <div className="mb-3 flex justify-end">
              <div className="inline-flex rounded-full bg-surface-2 p-0.5 text-xs font-medium">
                {(
                  [
                    ['store', 'Par magasin'],
                    ['recipe', 'Par recette'],
                    ['flat', 'Liste'],
                  ] as const
                )
                  .filter(([g]) => g !== 'store' || (stores.length > 0 && activeFilter === 'all'))
                  .map(([g, label]) => (
                    <button
                      key={g}
                      onClick={() => setGroup(g)}
                      className={clsx(
                        'h-7 rounded-full px-3 transition',
                        effectiveGroup === g ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink',
                      )}
                    >
                      {label}
                    </button>
                  ))}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-3">
            {groups.map((g) => (
              <section key={g.key} className="animate-pop rounded-[24px] bg-surface p-2 shadow-soft">
                {g.title && (
                  <h3 className="flex items-center gap-2 px-3 pt-2 pb-1 text-xs font-semibold tracking-[0.08em] text-muted uppercase">
                    {g.store && <StoreDot color={g.store.color} />}
                    {g.title}
                    <span className="font-normal tracking-normal normal-case opacity-70">· {g.items.length}</span>
                  </h3>
                )}
                <ul>
                  {g.items.map((it) => (
                    <Row key={it.id} it={it} />
                  ))}
                </ul>
              </section>
            ))}
            {todo.length === 0 && (
              <div className="animate-pop rounded-[24px] bg-sage-soft p-6 text-center font-medium text-sage">
                {activeFilter === 'all' ? 'Tout est dans le panier ! 🎉' : 'Rien à acheter ici 👌'}
              </div>
            )}
          </div>

          {done.length > 0 && (
            <section className="mt-8">
              <div className="mb-2 flex items-center justify-between px-1">
                <h3 className="text-sm font-semibold text-muted">Dans le panier ({done.length})</h3>
                {!locked && (
                  <button onClick={() => clear(true)} className="text-sm font-medium text-accent hover:underline">
                    Retirer les articles cochés
                  </button>
                )}
              </div>
              <ul className="rounded-[24px] bg-surface/60 p-2">
                {done.map((it) => (
                  <Row key={it.id} it={it} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <StorePicker
        open={!!picking}
        onClose={() => setPicking(null)}
        itemText={picking?.text ?? ''}
        current={picking?.store_id ?? null}
        onPick={(id) => picking && setStore(picking, id)}
      />

      <ShoppingHistory open={showHistory} onClose={() => setShowHistory(false)} locked={locked} />

      <PetReminder
        open={reminder}
        onClose={() => setReminder(false)}
        pets={settings.data?.pets ?? []}
        suggestions={settings.data?.pet_items ?? []}
        inList={all.filter((i) => !i.checked).map((i) => i.text)}
        onAdd={(t) => add(t, 'Animaux')}
        onLock={lockNow}
      />

      <Modal open={confirmAll} onClose={() => setConfirmAll(false)} title="Vider la liste ?">
        <p className="mb-6 text-muted">Tous les articles, cochés ou non, seront supprimés. Vous pourrez les récupérer depuis l’historique.</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="lg" onClick={() => setConfirmAll(false)}>
            Annuler
          </Button>
          <Button
            size="lg"
            onClick={() => {
              clear(false)
              setConfirmAll(false)
            }}
          >
            Vider
          </Button>
        </div>
      </Modal>
    </div>
  )
}
