/**
 * Mise à jour automatique de l'interface.
 *
 * Chaque réponse de l'API porte l'identifiant de l'interface déployée sur le serveur
 * (en-tête X-App-Build). S'il diffère de celui de l'interface en cours d'exécution
 * (par exemple une ancienne version gardée en cache par l'iPhone), on télécharge la
 * nouvelle version puis on recharge la page à un moment sans risque :
 *   - tout de suite sur la page de connexion, au démarrage ou si l'appli est en arrière-plan ;
 *   - sinon dès que l'appli passe en arrière-plan, avec un bouton « Mettre à jour » en attendant.
 */
import type { QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

declare const __BUILD_ID__: string
export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : ''

const loadedAt = Date.now()
let target: string | null = null // version disponible sur le serveur
let ready = false // nouvelle version téléchargée, prête à être chargée
let qc: QueryClient | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function checkBuild(serverBuild: string | null) {
  if (!BUILD_ID || !serverBuild || serverBuild === BUILD_ID || serverBuild === target) return
  target = serverBuild
  void prepare()
}

async function prepare() {
  // Service worker : on lui fait récupérer la nouvelle version (il l'active tout seul)
  const reg =
    'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration().catch(() => undefined) : undefined
  if (reg) {
    await reg.update().catch(() => {})
    if (reg.installing || reg.waiting) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 15_000)
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            clearTimeout(t)
            resolve()
          },
          { once: true },
        )
      })
    }
  }
  ready = true
  emit()
  const safe =
    location.pathname.startsWith('/connexion') ||
    document.visibilityState === 'hidden' ||
    Date.now() - loadedAt < 10_000
  if (safe) void reload()
}

export async function reload() {
  // garde-fou : jamais plus de 2 rechargements pour une même version (pas de boucle)
  const key = `mm-reload-${target}`
  const n = Number(sessionStorage.getItem(key) || 0)
  if (n >= 2) return
  sessionStorage.setItem(key, String(n + 1))
  // laisse partir les envois en cours et l'enregistrement de la copie locale (1 s)
  for (let i = 0; i < 20 && qc && qc.isMutating() > 0; i++) await new Promise((r) => setTimeout(r, 500))
  await new Promise((r) => setTimeout(r, 1200))
  location.reload()
}

/**
 * Bouton « Forcer la mise à jour » : supprime le service worker et les fichiers en cache,
 * puis recharge depuis le serveur. Les données hors ligne (IndexedDB) et les
 * modifications en attente sont conservées.
 */
export async function forceUpdate() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? []
    await Promise.all(regs.map((r) => r.unregister()))
    if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)))
  } catch {
    /* on recharge quand même */
  }
  location.replace(`/?v=${Date.now()}`)
}

export function startUpdateChecks(client: QueryClient) {
  qc = client
  const check = () =>
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => checkBuild(r.headers.get('X-App-Build')))
      .catch(() => {})
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (ready) void reload() // l'appli passe en arrière-plan : bon moment pour recharger
    } else check() // retour dans l'appli : y a-t-il une nouvelle version ?
  })
  setInterval(check, 30 * 60_000)
}

export function useUpdateReady() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => ready,
  )
}
