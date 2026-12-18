import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, User as UserIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../components/Layout'
import { Button, Input } from '../components/ui'
import { api, type User } from '../lib/api'
import { useAuth } from '../lib/auth'

const DEMO = [
  { d: 'Lun', m: 'Velouté de potimarron', c: 'from-orange-200 to-amber-300' },
  { d: 'Mar', m: 'Quiche lorraine', c: 'from-yellow-100 to-amber-200' },
  { d: 'Mer', m: 'Curry de pois chiches', c: 'from-amber-200 to-orange-300' },
  { d: 'Jeu', m: 'Gratin dauphinois', c: 'from-stone-100 to-yellow-200' },
]

export default function Login() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const nav = useNavigate()
  const loc = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const cfg = useQuery({
    queryKey: ['auth-config'],
    queryFn: () => api<{ ldap: boolean; app_name: string }>('/api/auth/config'),
  })

  if (user) return <Navigate to={(loc.state as { from?: string })?.from || '/'} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const u = await api<User>('/api/auth/login', { method: 'POST', json: { username, password } })
      qc.setQueryData(['me'], u)
      nav((loc.state as { from?: string })?.from || '/', { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-[#f3c9a8] via-[#eda47f] to-[#d9623b] p-14 text-[#2a160d] lg:flex lg:flex-col">
        <div className="flex items-center gap-3">
          <Logo className="shadow-md" />
          <span className="font-display text-xl font-semibold">MealManager</span>
        </div>
        <div className="mt-auto max-w-lg">
          <h1 className="font-display text-5xl leading-[1.05] font-semibold">
            Qu’est-ce qu’on mange
            <br />
            ce soir&nbsp;?
          </h1>
          <p className="mt-4 text-lg text-[#2a160d]/75">
            Les recettes de la famille, le menu de la semaine et la liste de courses, au même endroit.
          </p>
        </div>
        <div className="pointer-events-none absolute top-24 -right-10 flex w-80 rotate-[-6deg] flex-col gap-3">
          {DEMO.map((x, i) => (
            <div
              key={x.d}
              className="flex items-center gap-3 rounded-3xl bg-white/85 p-3 shadow-xl shadow-black/10 backdrop-blur"
              style={{ marginLeft: i % 2 ? 28 : 0 }}
            >
              <div className={`size-12 rounded-2xl bg-gradient-to-br ${x.c}`} />
              <div>
                <div className="text-xs font-semibold tracking-wide text-[#d9623b] uppercase">{x.d}</div>
                <div className="font-display font-semibold text-[#2a160d]">{x.m}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="absolute -bottom-32 -left-24 size-96 rounded-full bg-white/15 blur-2xl" />
      </div>

      <div className="pt-safe flex items-center justify-center p-6">
        <form onSubmit={submit} className="animate-pop w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo className="size-12 rounded-2xl" />
            <span className="font-display text-2xl font-semibold">MealManager</span>
          </div>
          <h2 className="font-display text-3xl font-semibold">Bon retour&nbsp;!</h2>
          <p className="mt-1.5 mb-8 text-muted">
            {cfg.data?.ldap ? 'Connectez-vous avec votre compte de la maison.' : 'Connectez-vous pour continuer.'}
          </p>
          <label className="mb-4 block">
            <span className="mb-1.5 block text-sm font-medium">Identifiant</span>
            <div className="relative">
              <UserIcon className="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-muted" />
              <Input
                autoFocus
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={cfg.data?.ldap ? 'prenom.nom' : 'admin'}
                className="pl-11"
                required
              />
            </div>
          </label>
          <label className="mb-6 block">
            <span className="mb-1.5 block text-sm font-medium">Mot de passe</span>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-muted" />
              <Input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pl-11"
                required
              />
            </div>
          </label>
          {error && (
            <div className="animate-pop mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}
          <Button type="submit" size="lg" loading={busy} className="w-full">
            Se connecter
          </Button>
          {cfg.data?.ldap && (
            <p className="mt-6 text-center text-xs text-muted">Authentification via Active Directory</p>
          )}
        </form>
      </div>
    </div>
  )
}
