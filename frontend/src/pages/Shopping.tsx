import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, ListChecks, Plus, ShoppingBasket, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { PageHeader } from '../components/Layout'
import { Button, EmptyState, Input, Modal, PageLoader } from '../components/ui'
import { api, type ShoppingItem } from '../lib/api'

export default function Shopping() {
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [grouped, setGrouped] = useState(() => localStorage.getItem('mm.groupShopping') !== '0')
  const [confirmAll, setConfirmAll] = useState(false)
  const key = ['shopping']
  // Rafraîchissement régulier : pratique quand on fait les courses à deux
  const items = useQuery({ queryKey: key, queryFn: () => api<ShoppingItem[]>('/api/shopping'), refetchInterval: 8000 })

  const add = useMutation({
    mutationFn: (t: string) => api('/api/shopping', { method: 'POST', json: { text: t } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
  const toggle = useMutation({
    mutationFn: (it: ShoppingItem) => api(`/api/shopping/${it.id}`, { method: 'PATCH', json: { checked: !it.checked } }),
    onMutate: async (it) => {
      await qc.cancelQueries({ queryKey: key })
      qc.setQueryData<ShoppingItem[]>(key, (old) => old?.map((x) => (x.id === it.id ? { ...x, checked: !x.checked } : x)))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  })
  const remove = useMutation({
    mutationFn: (id: number) => api(`/api/shopping/${id}`, { method: 'DELETE' }),
    onMutate: (id) => qc.setQueryData<ShoppingItem[]>(key, (old) => old?.filter((x) => x.id !== id)),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  })
  const clear = useMutation({
    mutationFn: (checkedOnly: boolean) => api(`/api/shopping/clear?checked_only=${checkedOnly}`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })

  const all = items.data ?? []
  const todo = all.filter((i) => !i.checked)
  const done = all.filter((i) => i.checked)
  const groups = new Map<string, ShoppingItem[]>()
  for (const it of todo) {
    const k = grouped ? it.source || 'Divers' : ''
    groups.set(k, [...(groups.get(k) ?? []), it])
  }

  const Row = ({ it }: { it: ShoppingItem }) => (
    <li className="group flex items-center gap-1">
      <button
        onClick={() => toggle.mutate(it)}
        className="flex min-h-12 flex-1 items-center gap-3 rounded-2xl px-3 py-2 text-left transition hover:bg-surface-2 active:scale-[0.99]"
      >
        <span
          className={clsx(
            'flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition',
            it.checked ? 'border-sage bg-sage text-white' : 'border-line group-hover:border-sage/60',
          )}
        >
          {it.checked && <Check className="size-3.5" strokeWidth={3} />}
        </span>
        <span className={clsx('leading-snug', it.checked && 'text-muted line-through')}>{it.text}</span>
      </button>
      <button
        onClick={() => remove.mutate(it.id)}
        aria-label="Supprimer"
        className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted opacity-60 transition hover:bg-surface-2 hover:text-ink sm:opacity-0 sm:group-hover:opacity-100"
      >
        <X className="size-4" />
      </button>
    </li>
  )

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        subtitle={all.length ? `${todo.length} à acheter · ${done.length} dans le panier` : ' '}
        title="Courses"
        actions={
          all.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setConfirmAll(true)}>
              <Trash2 className="size-4" /> Tout vider
            </Button>
          )
        }
      />

      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) add.mutate(text.trim())
          setText('')
        }}
        className="mb-6 flex gap-2"
      >
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ajouter un article : lait, pain, café…"
          className="h-12 shadow-soft"
          enterKeyHint="done"
        />
        <Button type="submit" size="lg" className="size-12 shrink-0 px-0" aria-label="Ajouter" disabled={!text.trim()}>
          <Plus className="size-5" />
        </Button>
      </form>

      {items.isLoading ? (
        <PageLoader />
      ) : all.length === 0 ? (
        <EmptyState icon={<ShoppingBasket className="size-6" />} title="Liste vide">
          Ajoutez des articles ci-dessus, ou générez la liste depuis le menu de la semaine avec « Faire la liste ».
        </EmptyState>
      ) : (
        <>
          {todo.length > 0 && (
            <div className="mb-3 flex justify-end">
              <button
                onClick={() => {
                  localStorage.setItem('mm.groupShopping', grouped ? '0' : '1')
                  setGrouped(!grouped)
                }}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"
              >
                <ListChecks className="size-4" /> {grouped ? 'Liste simple' : 'Grouper par recette'}
              </button>
            </div>
          )}
          <div className="flex flex-col gap-3">
            {[...groups.entries()].map(([g, list]) => (
              <section key={g} className="animate-pop rounded-[24px] bg-surface p-2 shadow-soft">
                {g && <h3 className="px-3 pt-2 pb-1 text-xs font-semibold tracking-[0.08em] text-muted uppercase">{g}</h3>}
                <ul>
                  {list.map((it) => (
                    <Row key={it.id} it={it} />
                  ))}
                </ul>
              </section>
            ))}
            {todo.length === 0 && (
              <div className="animate-pop rounded-[24px] bg-sage-soft p-6 text-center font-medium text-sage">
                Tout est dans le panier&nbsp;! 🎉
              </div>
            )}
          </div>

          {done.length > 0 && (
            <section className="mt-8">
              <div className="mb-2 flex items-center justify-between px-1">
                <h3 className="text-sm font-semibold text-muted">Dans le panier ({done.length})</h3>
                <button onClick={() => clear.mutate(true)} className="text-sm font-medium text-accent hover:underline">
                  Retirer les articles cochés
                </button>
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

      <Modal open={confirmAll} onClose={() => setConfirmAll(false)} title="Vider la liste ?">
        <p className="mb-6 text-muted">Tous les articles, cochés ou non, seront supprimés.</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="lg" onClick={() => setConfirmAll(false)}>
            Annuler
          </Button>
          <Button
            size="lg"
            onClick={() => {
              clear.mutate(false)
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
