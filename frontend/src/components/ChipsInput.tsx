import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Button, Input } from './ui'

/** Petite liste de mots modifiable : une pastille par valeur, un champ pour en ajouter. */
export function ChipsInput({
  value,
  onChange,
  placeholder,
  disabled,
  max = 10,
  label,
}: {
  value: string[]
  onChange: (v: string[]) => void
  placeholder: string
  disabled?: boolean
  max?: number
  label: string
}) {
  const [text, setText] = useState('')
  const full = value.length >= max

  function add() {
    const t = text.trim().replace(/\s+/g, ' ').slice(0, 40)
    setText('')
    if (!t || value.some((v) => v.toLowerCase() === t.toLowerCase())) return
    onChange([...value, t])
  }

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((v) => (
            <span
              key={v}
              className="inline-flex h-9 items-center gap-1 rounded-full bg-surface-2 pr-1 pl-3.5 text-sm font-medium"
            >
              {v}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onChange(value.filter((x) => x !== v))}
                  className="flex size-7 items-center justify-center rounded-full text-muted transition hover:bg-line hover:text-ink"
                  aria-label={`Retirer ${v}`}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {!disabled && !full && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={label} />
          <Button type="submit" variant="secondary" className="shrink-0" disabled={!text.trim()}>
            <Plus className="size-4" /> Ajouter
          </Button>
        </form>
      )}
    </div>
  )
}
