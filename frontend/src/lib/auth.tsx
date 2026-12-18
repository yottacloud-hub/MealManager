import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { api, setUnauthorizedHandler, type AppSettings, type User } from './api'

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
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<User>('/api/auth/me').catch(() => null),
    staleTime: Infinity,
  })
  useEffect(() => {
    setUnauthorizedHandler(() => qc.setQueryData(['me'], null))
  }, [qc])
  const value: AuthState = {
    user: me.data ?? null,
    loading: me.isLoading,
    refresh: () => qc.invalidateQueries({ queryKey: ['me'] }),
    logout: async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
      // On passe d'abord l'utilisateur à null (la garde redirige vers la connexion),
      // puis on vide le reste du cache sans détacher la requête « me ».
      qc.setQueryData(['me'], null)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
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
