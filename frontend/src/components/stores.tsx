import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, ChevronDown, ChevronUp, Plus, Store as StoreIcon, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { api, type Store } from '../lib/api'
import { storesQuery } from '../lib/queries'
import { Button, Input, Modal, useToast } from './ui'

export const STORE_COLORS = ['#d9623b', '#2f6db5', '#3f8f5a', '#b5452f', '#8a5cc2', '#c99a1e', '#2a9d9b', '#d14d8a', '#6b7280']

export function StoreDot({ color, className }: { color: string; className?: string }) {
  return <span className={clsx('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ background: color }} />
}

function useCreateStore() {
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: (name: string) => {
      const used = qc.getQueryData<Store[]>(storesQuery.queryKey) ?? []
      const color = STORE_COLORS.find((c) => !used.some((s) => s.color === c)) ?? STORE_COLORS[used.length % STORE_COLORS.length]
      return api<Store>('/api/stores', { method: 'POST', json: { name, color } })
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['stores'] }),
    onError: (e) => toast((e as Error).message, 'error'),
  })
}

/** Choix du magasin d'un article */
export function StorePicker({
  open,
  onClose,
  itemText,
  current,
  onPick,
}: {
  open: boolean
  onClose: () => void
  itemText: string
  current: number | null
  onPick: (storeId: number | null) => void
}) {
  const stores = useQuery(storesQuery)
  const create = useCreateStore()
  const [name, setName] = useState('')
  const pick = (id: number | null) => {
    onPick(id)
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title="Où l’acheter ?">
      <p className="-mt-1 mb-4 text-sm text-muted">
        « {itemText} » — ce choix sera retenu pour les prochaines fois.
      </p>
      <div className="grid gap-1.5">
        {stores.data?.map((s) => (
          <button
            key={s.id}
            onClick={() => pick(s.id)}
            className={clsx(
              'flex h-12 items-center gap-3 rounded-2xl px-4 text-left font-medium transition active:scale-[0.99]',
              current === s.id ? 'bg-ink text-bg' : 'bg-surface-2/70 hover:bg-surface-2',
            )}
          >
            <StoreDot color={s.color} className="size-3" />
            <span className="flex-1 truncate">{s.name}</span>
            {current === s.id && <Check className="size-4" />}
          </button>
        ))}
        <button
          onClick={() => pick(null)}
          className={clsx(
            'flex h-12 items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium transition',
            current === null ? 'bg-ink text-bg' : 'text-muted hover:bg-surface-2',
          )}
        >
          <span className="inline-block size-3 rounded-full border-2 border-dashed border-current" />
          <span className="flex-1">Aucun magasin</span>
          {current === null && <Check className="size-4" />}
        </button>
      </div>
      <form
        className="mt-4 flex gap-2 border-t border-line pt-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!name.trim()) return
          const s = await create.mutateAsync(name.trim())
          setName('')
          pick(s.id)
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouveau magasin : Grand Frais…" />
        <Button type="submit" variant="secondary" loading={create.isPending} disabled={!name.trim()}>
          <Plus className="size-4" /> Créer
        </Button>
      </form>
    </Modal>
  )
}

/** Gestion des magasins (Réglages) */
export function StoresManager() {
  const qc = useQueryClient()
  const toast = useToast()
  const stores = useQuery(storesQuery)
  const create = useCreateStore()
  const [name, setName] = useState('')
  const [colorFor, setColorFor] = useState<number | null>(null)
  const done = { onSuccess: () => qc.invalidateQueries({ queryKey: ['stores'] }), onError: (e: Error) => toast(e.message, 'error') }
  const patch = useMutation({
    mutationFn: ({ id, ...v }: { id: number; name?: string; color?: string }) =>
      api(`/api/stores/${id}`, { method: 'PATCH', json: v }),
    ...done,
  })
  const del = useMutation({
    mutationFn: (id: number) => api(`/api/stores/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stores'] })
      qc.invalidateQueries({ queryKey: ['shopping'] })
    },
  })
  const order = useMutation({
    mutationFn: (ids: number[]) => api('/api/stores/order', { method: 'PUT', json: ids }),
    ...done,
  })
  const list = stores.data ?? []
  const moveBy = (i: number, d: number) => {
    const ids = list.map((s) => s.id)
    ;[ids[i], ids[i + d]] = [ids[i + d], ids[i]]
    qc.setQueryData<Store[]>(storesQuery.queryKey, ids.map((id) => list.find((s) => s.id === id)!))
    order.mutate(ids)
  }

  return (
    <div className="flex flex-col gap-3">
      {list.length === 0 && (
        <div className="flex items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-3 text-sm text-muted">
          <StoreIcon className="size-4 shrink-0" />
          Ajoutez vos magasins pour trier la liste de courses (boucherie, marché, supermarché…).
        </div>
      )}
      <ul className="flex flex-col gap-1.5">
        {list.map((s, i) => (
          <li key={s.id} className="rounded-2xl bg-surface-2/60 p-1.5 pl-3">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setColorFor(colorFor === s.id ? null : s.id)}
                className="flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-surface"
                aria-label="Couleur"
              >
                <StoreDot color={s.color} className="size-4" />
              </button>
              <input
                defaultValue={s.name}
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== s.name && patch.mutate({ id: s.id, name: e.target.value.trim() })}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="h-9 min-w-0 flex-1 rounded-xl bg-transparent px-2 font-medium outline-none focus:bg-surface"
              />
              <button disabled={i === 0} onClick={() => moveBy(i, -1)} className="rounded-full p-1.5 text-muted hover:bg-surface disabled:opacity-30" aria-label="Monter">
                <ChevronUp className="size-4" />
              </button>
              <button disabled={i === list.length - 1} onClick={() => moveBy(i, 1)} className="rounded-full p-1.5 text-muted hover:bg-surface disabled:opacity-30" aria-label="Descendre">
                <ChevronDown className="size-4" />
              </button>
              <button onClick={() => del.mutate(s.id)} className="rounded-full p-1.5 text-muted hover:bg-surface hover:text-red-600" aria-label="Supprimer">
                <Trash2 className="size-4" />
              </button>
            </div>
            {colorFor === s.id && (
              <div className="animate-pop flex flex-wrap gap-2 px-1 pt-2 pb-1">
                {STORE_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => {
                      patch.mutate({ id: s.id, color: c })
                      setColorFor(null)
                    }}
                    className={clsx('size-7 rounded-full ring-offset-2 ring-offset-surface-2 transition', s.color === c && 'ring-2 ring-ink')}
                    style={{ background: c }}
                    aria-label={c}
                  />
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) create.mutate(name.trim(), { onSuccess: () => setName('') })
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Boucherie, Marché, Leclerc…" />
        <Button type="submit" variant="secondary" loading={create.isPending} disabled={!name.trim()}>
          <Plus className="size-4" /> Ajouter
        </Button>
      </form>
    </div>
  )
}
