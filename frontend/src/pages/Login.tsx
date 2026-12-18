import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Lock, ShieldCheck, User as UserIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../components/Layout'
import { CodeInput, ErrorBox, MfaEnroll, RecoveryCodes } from '../components/mfa'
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
  // Double authentification : 'code' = saisir le code, 'setup' = activation imposée, 'codes' = codes de secours
  const [step, setStep] = useState<'password' | 'code' | 'setup' | 'codes'>('password')
  const [mfaToken, setMfaToken] = useState('')
  const [code, setCode] = useState('')
  const [useRecovery, setUseRecovery] = useState(false)
  const [pending, setPending] = useState<{
    codes: string[]
    user: User
  } | null>(null)
  const cfg = useQuery({
    queryKey: ['auth-config'],
    queryFn: () => api<{ ldap: boolean; app_name: string }>('/api/auth/config'),
  })

  const finish = (u: User) => {
    qc.setQueryData(['me'], u)
    nav((loc.state as { from?: string })?.from || '/', { replace: true })
  }
  const restart = () => {
    setStep('password')
    setCode('')
    setPassword('')
    setUseRecovery(false)
    setError('')
  }

  if (user) return <Navigate to={(loc.state as { from?: string })?.from || '/'} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await api<
        User & {
          mfa_required?: boolean
          mfa_setup_required?: boolean
          mfa_token?: string
        }
      >('/api/auth/login', { method: 'POST', json: { username, password } })
      if (r.mfa_token) {
        setMfaToken(r.mfa_token)
        setStep(r.mfa_required ? 'code' : 'setup')
      } else finish(r)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      finish(
        await api<User>('/api/auth/mfa', {
          method: 'POST',
          json: { mfa_token: mfaToken, code },
        }),
      )
    } catch (err) {
      setError((err as Error).message)
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const back = (
    <button
      type="button"
      onClick={restart}
      className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
    >
      <ArrowLeft className="size-4" /> Retour
    </button>
  )
  let panel
  if (step === 'code') {
    panel = (
      <form onSubmit={submitCode} className="animate-pop w-full max-w-sm">
        {back}
        <div className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-sage-soft text-sage">
          <ShieldCheck className="size-7" />
        </div>
        <h2 className="font-display text-3xl font-semibold">Vérification</h2>
        <p className="mt-1.5 mb-8 text-muted">
          {useRecovery
            ? 'Saisissez un de vos codes de secours.'
            : 'Saisissez le code à 6 chiffres de votre application d’authentification.'}
        </p>
        <div className="mb-4">
          <CodeInput key={String(useRecovery)} value={code} onChange={setCode} recovery={useRecovery} />
        </div>
        {error && (
          <div className="mb-4">
            <ErrorBox>{error}</ErrorBox>
          </div>
        )}
        <Button
          type="submit"
          size="lg"
          loading={busy}
          disabled={useRecovery ? code.length < 10 : code.length !== 6}
          className="w-full"
        >
          Valider
        </Button>
        <button
          type="button"
          onClick={() => {
            setUseRecovery((v) => !v)
            setCode('')
            setError('')
          }}
          className="mt-6 w-full text-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline"
        >
          {useRecovery ? 'Utiliser l’application d’authentification' : 'Téléphone perdu ? Utiliser un code de secours'}
        </button>
      </form>
    )
  } else if (step === 'setup' || step === 'codes') {
    panel = (
      <div className="animate-pop w-full max-w-sm">
        {step === 'setup' && back}
        <h2 className="font-display text-3xl font-semibold">
          {step === 'setup' ? 'Sécurisez votre compte' : 'Codes de secours'}
        </h2>
        {step === 'setup' && (
          <p className="mt-1.5 mb-6 text-muted">La double authentification est obligatoire sur ce serveur.</p>
        )}
        <div className={step === 'codes' ? 'mt-4' : ''}>
          {step === 'setup' ? (
            <MfaEnroll
              mfaToken={mfaToken}
              onDone={(codes, u) => {
                if (u) setPending({ codes, user: u })
                setStep('codes')
              }}
            />
          ) : (
            pending && (
              <RecoveryCodes codes={pending.codes} onClose={() => finish(pending.user)} closeLabel="Continuer" />
            )
          )}
        </div>
      </div>
    )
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
        {panel ?? (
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
        )}
      </div>
    </div>
  )
}
