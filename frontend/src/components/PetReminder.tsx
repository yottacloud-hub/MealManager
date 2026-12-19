import clsx from 'clsx'
import { Check, Lock, PawPrint, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { petsLabel } from '../lib/pets'
import { Button, Input, Modal } from './ui'

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

/**
 * « As-tu pensé à Rex ? » : s'affiche quand on bloque la liste de courses (si le rappel est
 * activé dans les réglages). Un toucher sur un article l'ajoute à la liste, puis on bloque.
 */
export function PetReminder({
  open,
  onClose,
  pets,
  suggestions,
  inList,
  onAdd,
  onLock,
}: {
  open: boolean
  onClose: () => void
  pets: string[]
  suggestions: string[]
  /** textes des articles encore à acheter, pour signaler ce qui y est déjà */
  inList: string[]
  onAdd: (text: string) => void
  onLock: () => void
}) {
  const [text, setText] = useState('')
  const [added, setAdded] = useState<string[]>([])
  useEffect(() => {
    if (open) {
      setAdded([])
      setText('')
    }
  }, [open])

  const present = new Set([...inList, ...added].map(norm))
  const has = (s: string) => [...present].some((p) => p.includes(norm(s)))
  const add = (t: string) => {
    onAdd(t)
    setAdded((a) => [...a, t])
  }
  const names = petsLabel(pets)

  return (
    <Modal open={open} onClose={onClose} title={`As-tu pensé à ${names} ?`}>
      <div className="-mt-1 mb-5 flex items-start gap-3 rounded-2xl bg-sage-soft/70 px-4 py-3 text-sm text-ink/80">
        <PawPrint className="mt-0.5 size-4 shrink-0 text-sage" />
        <span>
          Avant de bloquer la liste, ajoutez ce qu’il faut pour {names}. Touchez un article pour l’ajouter à la liste.
        </span>
      </div>

      {suggestions.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {suggestions.map((s) => {
            const done = has(s)
            return (
              <button
                key={s}
                type="button"
                disabled={done}
                onClick={() => add(s)}
                className={clsx(
                  'inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition',
                  done ? 'border-sage/30 bg-sage-soft text-sage' : 'border-line hover:border-ink/30 active:scale-95',
                )}
              >
                {done ? <Check className="size-4" /> : <Plus className="size-4 text-muted" />}
                {s}
              </button>
            )
          })}
        </div>
      )}

      <form
        className="mb-6 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) add(text.trim())
          setText('')
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Autre chose : vermifuge, jouet…" />
        <Button type="submit" variant="secondary" className="shrink-0" disabled={!text.trim()}>
          Ajouter
        </Button>
      </form>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" size="lg" onClick={onClose}>
          Annuler
        </Button>
        <Button size="lg" onClick={onLock}>
          <Lock className="size-4" /> Bloquer
        </Button>
      </div>
      {added.length > 0 && <p className="mt-3 text-center text-xs text-muted">Ajouté : {added.join(', ')}</p>}
    </Modal>
  )
}
