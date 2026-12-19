import { queryOptions, type QueryClient } from '@tanstack/react-query'
import {
  api,
  imageUrl,
  type PlanEntry,
  type Recipe,
  type RecipeSummary,
  type ShoppingItem,
  type ShoppingLock,
  type Store,
} from './api'
import { addDays, iso } from './dates'

export const planQuery = (start: Date) => {
  const s = iso(start)
  const e = iso(addDays(start, 6))
  return queryOptions({
    queryKey: ['plan', s],
    queryFn: () => api<PlanEntry[]>(`/api/plan?start=${s}&end=${e}`),
  })
}

/** Toutes les recettes (le filtrage se fait sur l'appareil : fonctionne hors ligne) */
export const recipesQuery = queryOptions({
  queryKey: ['recipes', 'all'],
  queryFn: () => api<RecipeSummary[]>('/api/recipes'),
})

export const recipeQuery = (id: string | number) =>
  queryOptions({ queryKey: ['recipe', String(id)], queryFn: () => api<Recipe>(`/api/recipes/${id}`) })

export const shoppingQuery = queryOptions({
  queryKey: ['shopping'],
  queryFn: () => api<ShoppingItem[]>('/api/shopping'),
})

/** Clé à part : patchCache(['shopping']) touche toutes les clés qui commencent par 'shopping' */
export const shoppingLockQuery = queryOptions({
  queryKey: ['shopping-lock'],
  queryFn: () => api<ShoppingLock>('/api/shopping/lock'),
})

export const storesQuery = queryOptions({
  queryKey: ['stores'],
  queryFn: () => api<Store[]>('/api/stores'),
  staleTime: 60_000,
})

/**
 * Précharge ce qu'il faut pour utiliser l'appli sans réseau : recettes complètes,
 * menus de cette semaine et de la suivante (et leurs photos), courses, magasins.
 */
export async function prefetchForOffline(qc: QueryClient, weekStart: Date) {
  const full = await api<Recipe[]>('/api/recipes/export', { timeout: 60_000 })
  for (const r of full) qc.setQueryData(['recipe', String(r.id)], r)
  qc.setQueryData(recipesQuery.queryKey, full)
  await Promise.all([
    qc.prefetchQuery(shoppingQuery),
    qc.prefetchQuery(shoppingLockQuery),
    qc.prefetchQuery(storesQuery),
  ])
  for (const w of [weekStart, addDays(weekStart, 7)]) {
    const plan = await qc.fetchQuery(planQuery(w))
    for (const e of plan) {
      // le service worker met la photo en cache au passage
      if (e.recipe?.image) new Image().src = imageUrl(e.recipe.image)
    }
  }
}

/** Retrouve une recette (résumé) dans le cache, pour l'affichage immédiat */
export function cachedRecipe(qc: QueryClient, id: number): RecipeSummary | null {
  return qc.getQueryData<RecipeSummary[]>(recipesQuery.queryKey)?.find((r) => r.id === id) ?? null
}
