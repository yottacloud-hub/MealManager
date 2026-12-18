export const SLOT_LABEL: Record<string, string> = {
  breakfast: 'Petit-déj',
  lunch: 'Midi',
  snack: 'Goûter',
  dinner: 'Soir',
}
export const SLOT_LONG: Record<string, string> = {
  breakfast: 'Petit-déjeuner',
  lunch: 'Déjeuner',
  snack: 'Goûter',
  dinner: 'Dîner',
}

export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const parseIso = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const addDays = (d: Date, n: number) => {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

/** Début de semaine ; weekStart 0 = lundi */
export const startOfWeek = (d: Date, weekStart = 0) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = (x.getDay() + 6) % 7 // lundi = 0
  return addDays(x, -((dow - weekStart + 7) % 7))
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', opts)
export const dayName = (d: Date) => fmt({ weekday: 'long' }).format(d)
export const dayShort = (d: Date) => fmt({ weekday: 'short' }).format(d).replace('.', '')
export const monthShort = (d: Date) => fmt({ month: 'short' }).format(d).replace('.', '')
export const longDate = (d: Date) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(d)

export function weekTitle(start: Date) {
  const end = addDays(start, 6)
  const sameMonth = start.getMonth() === end.getMonth()
  const a = fmt(sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'long' }).format(start)
  const b = fmt({ day: 'numeric', month: 'long' }).format(end)
  return `${a} – ${b}`
}

export function relativeWeek(start: Date, weekStart = 0) {
  const diff = Math.round((start.getTime() - startOfWeek(new Date(), weekStart).getTime()) / (7 * 864e5))
  if (diff === 0) return 'Cette semaine'
  if (diff === 1) return 'La semaine prochaine'
  if (diff === -1) return 'La semaine dernière'
  return diff > 0 ? `Dans ${diff} semaines` : `Il y a ${-diff} semaines`
}

export const minutes = (m: number | null | undefined) => {
  if (!m) return ''
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`
}
