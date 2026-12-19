import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CloudOff, History, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { api, type ShoppingItem } from '../lib/api'
import { useOnline } from '../lib/offline'
import { shoppingQuery } from '../lib/queries'
import { Button, Modal, useToast } from './ui'

interface Snapshot {
  id: number
  created_at: string
  reason: string
  count: number
  checked: number
  preview: string[]
}

const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

function when(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const day = same(d, today) ? 'Aujourd’hui' : same(d, yesterday) ? 'Hier' : dayFmt.format(d)
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} à ${timeFmt.format(d)}`
}

/** Historique de la liste de courses : revenir à un état précédent */
export function ShoppingHistory({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const online = useOnline()
  const [restoring, setRestoring] = useState<number | null>(null)
  const list = useQuery({
    queryKey: ['shopping-history'],
    queryFn: () => api<Snapshot[]>('/api/shopping/history'),
    enabled: open,
    staleTime: 0,
  })
  const restore = useMutation({
    mutationFn: (id: number) => api<ShoppingItem[]>(`/api/shopping/history/${id}/restore`, { method: 'POST' }),
    onMutate: (id) => setRestoring(id),
    onSuccess: (items) => {
      qc.setQueryData(shoppingQuery.queryKey, items)
      qc.invalidateQueries({ queryKey: ['shopping-history'] })
      toast('Liste restaurée. L’ancienne version reste dans l’historique.')
      onClose()
    },
    onError: (e) => toast((e as Error).message, 'error'),
    onSettled: () => setRestoring(null),
  })
  const snaps = list.data ?? []

  return (
    <Modal open={open} onClose={onClose} title="Historique de la liste">
      <p className="-mt-1 mb-4 text-sm text-muted">
        La liste est sauvegardée avant chaque « Faire la liste », « Tout vider » ou retrait des articles cochés, et
        automatiquement au fil des modifications. Restaurer remplace la liste actuelle, qui reste elle aussi
        récupérable.
      </p>
      {!online ? (
        <div className="flex items-center gap-2 rounded-2xl bg-surface-2/70 px-4 py-3 text-sm text-muted">
          <CloudOff className="size-4" /> Disponible une fois la connexion revenue.
        </div>
      ) : list.isPending ? (
        <div className="py-8 text-center text-sm text-muted">Chargement…</div>
      ) : snaps.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted">
          <History className="size-6" />
          Aucune sauvegarde pour l’instant.
        </div>
      ) : (
        <ul className="-mx-1 flex max-h-[60vh] flex-col gap-2 overflow-y-auto px-1">
          {snaps.map((s) => (
            <li key={s.id} className="rounded-2xl bg-surface-2/60 p-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{when(s.created_at)}</div>
                  <div className="text-xs text-muted">
                    {s.reason} · {s.count} article{s.count > 1 ? 's' : ''}
                    {s.checked > 0 && ` (${s.checked} coché${s.checked > 1 ? 's' : ''})`}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={restoring === s.id}
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(s.id)}
                >
                  <RotateCcw className="size-3.5" /> Restaurer
                </Button>
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-ink/80">
                {s.preview.join(' · ')}
                {s.count > s.preview.length && ' …'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
