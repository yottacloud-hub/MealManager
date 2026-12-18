export type Slot = 'breakfast' | 'lunch' | 'snack' | 'dinner'

export interface User {
  id: number
  username: string
  display_name: string
  email: string
  is_admin: boolean
  source: string
}
export interface RecipeSummary {
  id: number
  name: string
  description: string
  image: string
  tags: string[]
  total_time: number | null
  prep_time: number | null
  cook_time: number | null
  rating: number
  favorite: boolean
}
export interface Recipe extends RecipeSummary {
  source_url: string
  servings: string
  ingredients: string[]
  instructions: string[]
  notes: string
  created_at: string
  updated_at: string
}
export type RecipeInput = Omit<Recipe, 'id' | 'created_at' | 'updated_at'>
export interface PlanEntry {
  id: number
  day: string
  slot: Slot
  recipe_id: number | null
  title: string
  note: string
  recipe: RecipeSummary | null
}
export interface ShoppingItem {
  id: number
  text: string
  checked: boolean
  source: string
}
export interface ApiToken {
  id: number
  name: string
  prefix: string
  created_at: string
  last_used: string | null
}
export interface AppSettings {
  slots: Slot[]
  week_start: number
  household_name: string
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let onUnauthorized: () => void = () => {}
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn)

export async function api<T = unknown>(path: string, opts: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...init } = opts
  const headers = new Headers(init.headers)
  if (json !== undefined) headers.set('Content-Type', 'application/json')
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers,
    body: json !== undefined ? JSON.stringify(json) : init.body,
  })
  if (res.status === 401 && !path.startsWith('/api/auth/login')) onUnauthorized()
  if (!res.ok) {
    let msg = `Erreur ${res.status}`
    try {
      const d = await res.json()
      if (typeof d.detail === 'string') msg = d.detail
      else if (Array.isArray(d.detail)) msg = 'Certains champs sont invalides'
    } catch {
      /* corps non JSON */
    }
    throw new ApiError(res.status, msg)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

export const imageUrl = (name: string) => (name ? `/media/${name}` : '')
