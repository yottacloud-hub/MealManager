import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { api, ApiError, setUnauthorizedHandler, type AppSettings, type User } from './api'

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
  })
  useEffect(() => {
    setUnauthorizedHandler(() => qc.setQueryData(['me'], null))
  }, [qc])
  const value: AuthState = {
    user: me.data ?? null,
    loading: restoring || (me.isPending && me.fetchStatus === 'fetching'),
    refresh: () => qc.invalidateQueries({ queryKey: ['me'] }),
    logout: async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
      // On passe d'abord l'utilisateur à null (la garde redirige vers la connexion),
      // puis on vide le reste du cache sans détacher la requête « me ».
      qc.setQueryData(['me'], null)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
      qc.getMutationCache().clear()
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
