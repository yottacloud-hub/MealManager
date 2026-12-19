/**
 * Mode hors ligne :
 * - les données lues sont conservées sur l'appareil (IndexedDB) et affichées immédiatement ;
 * - les modifications passent par une file d'attente unique (mutationKey ['api']), exécutées
 *   dans l'ordre, mises en pause sans réseau, conservées même si l'appli est fermée, puis
 *   rejouées au retour de la connexion.
 */
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import {
  onlineManager,
  QueryClient,
  useMutation,
  useMutationState,
} from '@tanstack/react-query'
import { del, get, set } from 'idb-keyval'
import { useSyncExternalStore } from 'react'
import { api, ApiError, NetworkError } from './api'

export type ApiCall = { path: string; method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'; json?: unknown }

export const CACHE_VERSION = 'mm-cache-v1'
/**
 * Durée de conservation de la copie locale. Attention : doit rester sous ~24,8 jours,
 * limite des minuteries du navigateur (au-delà, le cache est vidé immédiatement).
 */
export const CACHE_MAX_AGE = 1000 * 60 * 60 * 24 * 20

export const persister = createAsyncStoragePersister({
  storage: { getItem: get, setItem: set, removeItem: del },
  key: CACHE_VERSION,
  throttleTime: 1000,
})

export function createQueryClient() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        gcTime: CACHE_MAX_AGE, // nécessaire pour la copie locale
        refetchOnWindowFocus: true,
        retry: (n, err) => err instanceof NetworkError || n < 1,
      },
    },
  })

  qc.setMutationDefaults(['api'], {
    mutationFn: (c: ApiCall) => api(c.path, { method: c.method, json: c.json }),
    // Erreur réseau : on réessaie ; hors ligne, la mutation se met en pause jusqu'au retour du réseau
    retry: (_n, err) => err instanceof NetworkError,
    retryDelay: 1500,
    scope: { id: 'sync' }, // une à la fois, dans l'ordre
    onError: (err) => {
      if (err instanceof ApiError && err.status !== 401) {
        window.dispatchEvent(new CustomEvent('mm:sync-error', { detail: err.message }))
      }
    },
    onSettled: (_d, _e, c: ApiCall) => {
      // On ne recharge depuis le serveur qu'une fois la file vide, pour ne pas écraser
      // les modifications locales encore en attente.
      if (qc.isMutating({ mutationKey: ['api'] }) > 1) return
      const keys = c.path.startsWith('/api/shopping')
        ? [['shopping'], ['shopping-lock']]
        : c.path.startsWith('/api/plan')
          ? [['plan']]
          : [['recipes'], ['recipe'], ['plan']]
      keys.forEach((queryKey) => qc.invalidateQueries({ queryKey }))
    },
  })
  return qc
}

/** Le reverse proxy peut répondre alors que le serveur est tombé : on sonde /api/health. */
export function startConnectivityProbe() {
  let timer: number | undefined
  const probe = async () => {
    try {
      const r = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      if (r.ok) onlineManager.setOnline(true)
    } catch {
      /* toujours hors ligne */
    }
  }
  onlineManager.subscribe((online) => {
    window.clearInterval(timer)
    if (!online) timer = window.setInterval(probe, 8000)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !onlineManager.isOnline()) probe()
  })
}

export function useOnline() {
  return useSyncExternalStore(
    (cb) => onlineManager.subscribe(cb),
    () => onlineManager.isOnline(),
  )
}

export function usePendingCount() {
  return useMutationState({ filters: { mutationKey: ['api'], status: 'pending' } }).length
}

/**
 * Envoie une modification via la file d'attente.
 * `apply` met à jour l'affichage tout de suite (mise à jour optimiste).
 */
export function useSend() {
  const m = useMutation<unknown, Error, ApiCall>({ mutationKey: ['api'] })
  return (call: ApiCall, apply?: () => void) => {
    if (apply) apply()
    m.mutate(call)
  }
}

/** Mise à jour optimiste d'une donnée en cache, si elle existe. */
export function patchCache<T>(qc: QueryClient, key: readonly unknown[], fn: (old: T) => T) {
  qc.cancelQueries({ queryKey: key })
  qc.setQueriesData<T>({ queryKey: key }, (old) => (old === undefined ? old : fn(old)))
}

export const tempId = () => -Math.floor(Date.now() + Math.random() * 1000)
