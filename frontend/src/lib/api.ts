export type Slot = 'breakfast' | 'lunch' | 'snack' | 'dinner'

export interface User {
  id: number
  username: string
  display_name: string
  email: string
  is_admin: boolean
  source: string
  mfa_enabled: boolean
}
/** Ingrédients au choix : « Accompagnement » = Frites ou Légumes */
export interface ChoiceOption {
  name: string
  ingredients: string[]
}
export interface ChoiceGroup {
  label: string
  options: ChoiceOption[]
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
  difficulty?: number | null // 1 facile, 2 moyen, 3 difficile
  favorite: boolean
  choices?: ChoiceGroup[]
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
  choices?: number[]
  leftover_of?: number | null // restes d'un autre repas
  recipe: RecipeSummary | null
}
export interface ShoppingItem {
  id: number
  text: string
  checked: boolean
  source: string
  store_id: number | null
  // lignes regroupées dans cet article (même ingrédient dans plusieurs recettes)
  parts?: { text: string; source: string; qty?: string }[]
}
export interface Store {
  id: number
  name: string
  color: string
  position: number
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
  home_assistant: boolean
  calendar: boolean
  pets_enabled: boolean
  pets: string[]
  pet_items: string[]
}
export interface ShoppingLock {
  locked: boolean
  by?: string
  at?: string | null
}

import { onlineManager } from '@tanstack/react-query'
import { checkBuild } from './update'

/** Serveur injoignable (pas de réseau, délai dépassé, reverse proxy sans réponse) */
export class NetworkError extends Error {
  constructor() {
    super('Pas de connexion au serveur')
  }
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

/**
 * JSON en ASCII pur : les accents deviennent \u00e9 et « % » \u0025. C'est du JSON standard (le
 * serveur lit le même texte), mais les WAF stricts refusent ces caractères (Sophos XG, règle 920272).
 */
export const asciiJson = (v: unknown) =>
  JSON.stringify(v).replace(/[%\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))

export async function api<T = unknown>(
  path: string,
  opts: RequestInit & { json?: unknown; timeout?: number } = {},
): Promise<T> {
  const { json, timeout = 20_000, ...init } = opts
  const headers = new Headers(init.headers)
  if (json !== undefined) headers.set('Content-Type', 'application/json')
  // WAF stricts (Sophos XG) : seules GET et POST passent (règle 911100) -> la vraie méthode
  // voyage dans un en-tête que le serveur interprète
  const method = (init.method ?? 'GET').toUpperCase()
  if (method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    headers.set('X-HTTP-Method-Override', method)
    init.method = 'POST'
  }
  let res: Response
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(timeout),
      ...init,
      headers,
      body: json !== undefined ? asciiJson(json) : init.body,
    })
  } catch {
    onlineManager.setOnline(false)
    throw new NetworkError()
  }
  checkBuild(res.headers.get('X-App-Build'))
  // 502/503/504 : le reverse proxy ne joint pas l'appli -> traité comme hors ligne
  if (res.status >= 502 && res.status <= 504) {
    onlineManager.setOnline(false)
    throw new NetworkError()
  }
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
