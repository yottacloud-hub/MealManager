import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { api, ApiError, setUnauthorizedHandler, type AppSettings, type User } from './api'
import { persister } from './offline'

interface AuthState {
  user: User | null
  loading: boolean
  refresh: () => void
  logout: () => Promise<void>
}
const Ctx = createContext<AuthState>({ user: null, loading: true, refresh: () => {}, logout: async () => {} })
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const restoring = useIsRestoring()
  const me = useQuery({
    queryKey: ['me'],
    // 401 = déconnecté ; une erreur réseau garde l'utilisateur en cache (mode hors ligne)
    queryFn: () =>
      api<User>('/api/auth/me').catch((e) => {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }),
    staleTime: 5 * 60_000,
    // À chaque ouverture, on revérifie la session : le cache local peut être en retard
    // (rechargement juste après la connexion, session expirée…).
    refetchOnMount: 'always',
  })
  useEffect(() => {
    setUnauthorizedHandler(() => qc.setQueryData(['me'], null))
  }, [qc])
  const value: AuthState = {
    user: me.data ?? null,
    // un « déconnecté » venu du cache est revérifié avant d'afficher la page de connexion
    loading: restoring || (!me.data && me.fetchStatus === 'fetching'),
    refresh: () => qc.invalidateQueries({ queryKey: ['me'] }),
    logout: async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
      // On passe d'abord l'utilisateur à null (la garde redirige vers la connexion),
      // puis on vide le reste du cache sans détacher la requête « me ».
      qc.setQueryData(['me'], null)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
      qc.getMutationCache().clear()
      // copie locale effacée tout de suite (sinon enregistrée avec jusqu'à 1 s de retard)
      await persister.removeClient()
    },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAppSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => api<AppSettings>('/api/settings'),
    staleTime: 60_000,
  })
}
