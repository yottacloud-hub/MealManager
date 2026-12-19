import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  CalendarDays,
  Check,
  Copy,
  DatabaseBackup,
  Download,
  Home,
  KeyRound,
  LogOut,
  PawPrint,
  PlugZap,
  Plus,
  Server,
  ShieldCheck,
  ShieldOff,
  Share,
  RefreshCw,
  Smartphone,
  SquarePlus,
  Store,
  Trash2,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { PageHeader, useLogout } from '../components/Layout'
import { ChipsInput } from '../components/ChipsInput'
import { CodeInput, MfaEnroll, RecoveryCodes } from '../components/mfa'
import { StoresManager } from '../components/stores'
import { Button, Input, Label, Modal, Switch, useToast } from '../components/ui'
import { api, type ApiToken, type AppSettings, type Slot, type User } from '../lib/api'
import { useAppSettings, useAuth } from '../lib/auth'
import { petsLabel } from '../lib/pets'
import { BUILD_ID, forceUpdate } from '../lib/update'
import { SLOT_LONG } from '../lib/dates'

function Section({
  icon,
  title,
  desc,
  children,
}: {
  icon: ReactNode
  title: string
  desc?: string
  children: ReactNode
}) {
  return (
    <section className="animate-pop rounded-[28px] bg-surface p-5 shadow-soft sm:p-7">
      <div className="mb-5 flex items-start gap-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-ink/80">
          {icon}
        </div>
        <div>
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          {desc && <p className="text-sm text-muted">{desc}</p>}
        </div>
      </div>
      {children}
    </section>
  )
}

function CopyBlock({ value, label }: { value: string; label?: string }) {
  const [ok, setOk] = useState(false)
  return (
    <div>
      {label && <Label>{label}</Label>}
      <div className="relative">
        <pre className="max-h-72 overflow-auto rounded-2xl bg-surface-2 p-4 pr-12 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
          {value}
        </pre>
        <button
          onClick={() => {
            navigator.clipboard?.writeText(value)
            setOk(true)
            setTimeout(() => setOk(false), 1500)
          }}
          className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-xl bg-surface text-muted shadow-sm hover:text-ink"
          aria-label="Copier"
        >
          {ok ? <Check className="size-4 text-sage" /> : <Copy className="size-4" />}
        </button>
      </div>
    </div>
  )
}

function Security() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const status = useQuery({
    queryKey: ['mfa-status'],
    queryFn: () =>
      api<{ enabled: boolean; recovery_left: number; required: boolean; local_only?: boolean }>('/api/auth/mfa/status'),
  })
  // enroll = activation, codes = affichage des codes, disable / regen = confirmation par un code
  const [modal, setModal] = useState<null | 'enroll' | 'codes' | 'disable' | 'regen'>(null)
  const [codes, setCodes] = useState<string[]>([])
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const close = () => {
    setModal(null)
    setCode('')
    setError('')
  }
  const refresh = (enabled: boolean) => {
    qc.setQueryData(['me'], (u: User | null | undefined) => (u ? { ...u, mfa_enabled: enabled } : u))
    qc.invalidateQueries({ queryKey: ['mfa-status'] })
  }
  const confirm = useMutation({
    mutationFn: () =>
      modal === 'disable'
        ? api('/api/auth/mfa/disable', { method: 'POST', json: { code } })
        : api<{ recovery_codes: string[] }>('/api/auth/mfa/recovery-codes', {
            method: 'POST',
            json: { code },
          }),
    onSuccess: (r) => {
      if (modal === 'disable') {
        refresh(false)
        close()
        toast('Double authentification désactivée')
      } else {
        setCodes((r as { recovery_codes: string[] }).recovery_codes)
        refresh(true)
        setCode('')
        setModal('codes')
      }
    },
    onError: (e) => {
      setError((e as Error).message)
      setCode('')
    },
  })
  const s = status.data
  const enabled = s?.enabled ?? user?.mfa_enabled

  return (
    <Section
      icon={<ShieldCheck className="size-5" />}
      title="Sécurité"
      desc="Double authentification : un code à 6 chiffres de votre téléphone en plus du mot de passe."
    >
      {s?.local_only ? (
        <div className="flex items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-3">
          <span className="size-2.5 rounded-full bg-sage" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">Compte limité au réseau local</div>
            <div className="text-xs text-muted">
              Ce compte n’est accepté que depuis le réseau de la maison : la double authentification ne s’applique pas.
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-3">
          <span className={clsx('size-2.5 rounded-full', enabled ? 'bg-sage' : 'bg-muted')} />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">Double authentification {enabled ? 'activée' : 'désactivée'}</div>
            <div className="text-xs text-muted">
              {enabled
                ? `${s?.recovery_left ?? '…'} code${(s?.recovery_left ?? 0) > 1 ? 's' : ''} de secours restant${(s?.recovery_left ?? 0) > 1 ? 's' : ''}`
                : s?.required
                  ? 'Obligatoire sur ce serveur'
                  : 'Recommandée si l’appli est accessible depuis Internet'}
            </div>
          </div>
          {enabled ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setModal('regen')}>
                Nouveaux codes de secours
              </Button>
              {!s?.required && (
                <Button size="sm" variant="danger" onClick={() => setModal('disable')}>
                  <ShieldOff className="size-4" /> Désactiver
                </Button>
              )}
            </div>
          ) : (
            <Button size="sm" onClick={() => setModal('enroll')}>
              <ShieldCheck className="size-4" /> Activer
            </Button>
          )}
        </div>
      )}

      <Modal open={modal === 'enroll'} onClose={close} title="Activer la double authentification">
        <MfaEnroll
          onDone={(c) => {
            setCodes(c)
            refresh(true)
            setModal('codes')
          }}
        />
      </Modal>
      <Modal open={modal === 'codes'} onClose={close} title="Codes de secours">
        <RecoveryCodes codes={codes} onClose={close} />
      </Modal>
      <Modal
        open={modal === 'disable' || modal === 'regen'}
        onClose={close}
        title={modal === 'disable' ? 'Désactiver la double authentification' : 'Nouveaux codes de secours'}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setError('')
            confirm.mutate()
          }}
        >
          <p className="text-sm text-muted">
            {modal === 'disable'
              ? 'Confirmez avec un code de votre application (ou un code de secours).'
              : 'Les anciens codes de secours ne fonctionneront plus. Confirmez avec un code de votre application.'}
          </p>
          <CodeInput value={code} onChange={setCode} />
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <Button
            type="submit"
            size="lg"
            variant={modal === 'disable' ? 'danger' : 'primary'}
            loading={confirm.isPending}
            disabled={code.length !== 6}
          >
            Confirmer
          </Button>
        </form>
      </Modal>
    </Section>
  )
}

function HouseSettings() {
  const { user } = useAuth()
  const settings = useAppSettings()
  const qc = useQueryClient()
  const toast = useToast()
  const save = useMutation({
    mutationFn: (v: Partial<AppSettings>) => api<AppSettings>('/api/settings', { method: 'PUT', json: v }),
    onSuccess: (d) => {
      qc.setQueryData(['settings'], d)
      toast('Réglages enregistrés')
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })
  const [name, setName] = useState<string | null>(null)
  if (!settings.data) return null
  const s = settings.data
  const disabled = !user?.is_admin
  const toggleSlot = (slot: Slot) =>
    save.mutate({
      slots: s.slots.includes(slot) ? s.slots.filter((x) => x !== slot) : [...s.slots, slot],
    })

  return (
    <Section
      icon={<Home className="size-5" />}
      title="La maison"
      desc={disabled ? 'Modifiable par un administrateur.' : undefined}
    >
      <div className="flex flex-col gap-5">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (name !== null) save.mutate({ household_name: name })
          }}
        >
          <Label>Nom du foyer</Label>
          <div className="flex gap-2">
            <Input disabled={disabled} value={name ?? s.household_name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" variant="secondary" disabled={disabled || name === null}>
              OK
            </Button>
          </div>
        </form>
        <div>
          <Label>Repas affichés dans la semaine</Label>
          <div className="flex flex-wrap gap-2">
            {(['breakfast', 'lunch', 'snack', 'dinner'] as Slot[]).map((slot) => (
              <button
                key={slot}
                disabled={disabled}
                onClick={() => toggleSlot(slot)}
                className={clsx(
                  'inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition disabled:opacity-60',
                  s.slots.includes(slot) ? 'border-ink bg-ink text-bg' : 'border-line hover:border-ink/30',
                )}
              >
                {s.slots.includes(slot) && <Check className="size-4" />}
                {SLOT_LONG[slot]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <Label>La semaine commence le</Label>
          <div className="flex flex-wrap gap-2">
            {['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'].map((d, i) => (
              <button
                key={d}
                disabled={disabled}
                onClick={() => save.mutate({ week_start: i })}
                className={clsx(
                  'h-10 rounded-full border px-4 text-sm font-medium transition disabled:opacity-60',
                  s.week_start === i ? 'border-ink bg-ink text-bg' : 'border-line hover:border-ink/30',
                )}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Section>
  )
}

function PetsSettings() {
  const { user } = useAuth()
  const settings = useAppSettings()
  const qc = useQueryClient()
  const toast = useToast()
  const save = useMutation({
    mutationFn: (v: Partial<AppSettings>) => api<AppSettings>('/api/settings', { method: 'PUT', json: v }),
    onMutate: (v) => {
      // affichage immédiat (pastilles, interrupteur)
      const old = qc.getQueryData<AppSettings>(['settings'])
      if (old) qc.setQueryData(['settings'], { ...old, ...v })
      return old
    },
    onSuccess: (d) => qc.setQueryData(['settings'], d),
    onError: (e, _v, old) => {
      if (old) qc.setQueryData(['settings'], old)
      toast((e as Error).message, 'error')
    },
  })
  if (!settings.data) return null
  const s = settings.data
  const disabled = !user?.is_admin

  return (
    <Section
      icon={<PawPrint className="size-5" />}
      title="Animaux de compagnie"
      desc={
        disabled
          ? 'Modifiable par un administrateur.'
          : 'Un petit rappel quand vous bloquez la liste de courses, pour ne pas oublier les croquettes.'
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-medium">Rappel avant de bloquer les courses</div>
            <div className="text-sm text-muted">
              {s.pets_enabled && s.pets.length
                ? `« As-tu pensé à ${petsLabel(s.pets)} ? »`
                : s.pets_enabled
                  ? 'Ajoutez le nom de vos animaux ci-dessous.'
                  : 'Désactivé'}
            </div>
          </div>
          <Switch
            checked={s.pets_enabled}
            disabled={disabled || save.isPending}
            onChange={(v) => save.mutate({ pets_enabled: v })}
            label="Rappel animaux de compagnie"
          />
        </div>
        {s.pets_enabled && (
          <>
            <div>
              <Label>Nom des animaux</Label>
              <ChipsInput
                value={s.pets}
                onChange={(pets) => save.mutate({ pets })}
                placeholder="Ex. : Rex, Minou…"
                label="Nom d’un animal"
                disabled={disabled}
              />
            </div>
            <div>
              <Label>Articles proposés dans le rappel</Label>
              <ChipsInput
                value={s.pet_items}
                onChange={(pet_items) => save.mutate({ pet_items })}
                placeholder="Ex. : croquettes, litière…"
                label="Article pour les animaux"
                disabled={disabled}
                max={20}
              />
            </div>
          </>
        )}
      </div>
    </Section>
  )
}

function Integrations() {
  const { user } = useAuth()
  const settings = useAppSettings()
  const qc = useQueryClient()
  const toast = useToast()
  const save = useMutation({
    mutationFn: (v: Partial<AppSettings>) => api<AppSettings>('/api/settings', { method: 'PUT', json: v }),
    onSuccess: (d) => qc.setQueryData(['settings'], d),
    onError: (e) => toast((e as Error).message, 'error'),
  })
  const tokens = useQuery({
    queryKey: ['tokens'],
    queryFn: () => api<ApiToken[]>('/api/tokens'),
  })
  const [fresh, setFresh] = useState<string | null>(null)
  const [name, setName] = useState('Home Assistant')
  const create = useMutation({
    mutationFn: () => api<{ token: string }>('/api/tokens', { method: 'POST', json: { name } }),
    onSuccess: (d) => {
      setFresh(d.token)
      qc.invalidateQueries({ queryKey: ['tokens'] })
    },
  })
  const del = useMutation({
    mutationFn: (id: number) => api(`/api/tokens/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tokens'] })
      toast('Jeton révoqué')
    },
  })
  const origin = window.location.origin
  const tok = fresh ?? '<VOTRE_JETON>'
  const haYaml = `# configuration.yaml de Home Assistant
rest:
  - resource: ${origin}/api/integrations/home-assistant
    headers:
      Authorization: Bearer ${tok}
    scan_interval: 900
    sensor:
      - name: "Repas du jour"
        unique_id: mealmanager_repas_du_jour
        icon: mdi:silverware-fork-knife
        value_template: "{{ value_json.state }}"
        json_attributes:
          - today
          - tomorrow
          - week`
  const ha = settings.data?.home_assistant ?? true
  const ics = settings.data?.calendar ?? true
  const isAdmin = !!user?.is_admin
  if (!isAdmin && !ha && !ics) return null
  const toggles = [
    {
      key: 'home_assistant' as const,
      label: 'Home Assistant',
      desc: 'Capteur « Repas du jour » pour votre tableau de bord',
      on: ha,
    },
    {
      key: 'calendar' as const,
      label: 'Calendrier',
      desc: 'Abonnement iPhone, Google ou Home Assistant',
      on: ics,
    },
  ]

  return (
    <Section
      icon={<PlugZap className="size-5" />}
      title="Home Assistant & calendrier"
      desc="Affichez le menu sur votre tableau de bord ou dans le Calendrier de l’iPhone."
    >
      <div className="flex flex-col gap-5">
        <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line">
          {toggles.map((t) => (
            <li key={t.key} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{t.label}</div>
                <div className="text-xs text-muted">
                  {isAdmin ? t.desc : t.on ? 'Activé' : 'Désactivé par un administrateur'}
                </div>
              </div>
              <Switch
                label={t.label}
                checked={t.on}
                disabled={!isAdmin || save.isPending}
                onChange={(v) => save.mutate({ [t.key]: v })}
              />
            </li>
          ))}
        </ul>
        {(ha || ics) && (
          <div>
            <Label>Jetons d’accès</Label>
            {tokens.data?.length ? (
              <ul className="mb-3 flex flex-col gap-1.5">
                {tokens.data.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-2.5">
                    <KeyRound className="size-4 text-muted" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{t.name}</div>
                      <div className="text-xs text-muted">
                        {t.prefix}… ·{' '}
                        {t.last_used
                          ? `utilisé le ${new Date(t.last_used).toLocaleDateString('fr-FR')}`
                          : 'jamais utilisé'}
                      </div>
                    </div>
                    <button
                      onClick={() => del.mutate(t.id)}
                      className="rounded-full p-2 text-muted hover:bg-surface hover:text-red-600"
                      aria-label="Révoquer"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                create.mutate()
              }}
            >
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du jeton" required />
              <Button type="submit" variant="secondary" loading={create.isPending}>
                <Plus className="size-4" /> Créer
              </Button>
            </form>
            {fresh && (
              <div className="animate-pop mt-3 rounded-2xl border border-accent/30 bg-accent-soft p-4">
                <div className="mb-2 text-sm font-medium text-accent">
                  Copiez ce jeton maintenant : il ne sera plus affiché.
                </div>
                <CopyBlock value={fresh} />
              </div>
            )}
          </div>
        )}
        {ha && <CopyBlock label="Capteur Home Assistant" value={haYaml} />}
        {ics && (
          <>
            <CopyBlock
              label="Abonnement calendrier (iPhone, Google, Home Assistant)"
              value={`${origin}/api/integrations/calendar.ics?token=${tok}`}
            />
            <p className="text-xs text-muted">
              Sur iPhone : Réglages › Calendrier › Comptes › Ajouter un compte › Autre › S’abonner à un calendrier.
            </p>
          </>
        )}
      </div>
    </Section>
  )
}

function Admin() {
  const toast = useToast()
  const qc = useQueryClient()
  const reset = useMutation({
    mutationFn: (username: string) =>
      api(`/api/admin/users/${encodeURIComponent(username)}/mfa-reset`, {
        method: 'POST',
      }),
    onSuccess: (_, username) => {
      qc.invalidateQueries({ queryKey: ['admin-info'] })
      toast(`Double authentification de ${username} réinitialisée`)
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })
  const info = useQuery({
    queryKey: ['admin-info'],
    queryFn: () =>
      api<{
        version: string
        ldap_enabled: boolean
        ldap_url: string
        mfa_required: boolean
        users: {
          username: string
          display_name: string
          is_admin: boolean
          source: string
          last_login: string | null
          mfa_enabled: boolean
        }[]
      }>('/api/admin/info'),
  })
  const test = useMutation({
    mutationFn: () =>
      api<{ ok: boolean; message: string }>('/api/admin/ldap-test', {
        method: 'POST',
      }),
    onSuccess: (r) => toast(r.message, r.ok ? 'ok' : 'error'),
  })
  if (!info.data) return null
  return (
    <Section icon={<Server className="size-5" />} title="Administration" desc={`Version ${info.data.version}`}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-3">
          <span className={clsx('size-2.5 rounded-full', info.data.ldap_enabled ? 'bg-sage' : 'bg-muted')} />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">Active Directory {info.data.ldap_enabled ? 'activé' : 'désactivé'}</div>
            <div className="truncate text-xs text-muted">
              {info.data.ldap_url || 'Configurez LDAP_* dans le fichier .env'}
            </div>
          </div>
          {info.data.ldap_enabled && (
            <Button size="sm" variant="secondary" onClick={() => test.mutate()} loading={test.isPending}>
              Tester
            </Button>
          )}
        </div>
        <div>
          <Label>Membres</Label>
          <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line">
            {info.data.users.map((u) => (
              <li key={u.username} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{u.display_name || u.username}</div>
                  <div className="text-xs text-muted">
                    {u.username} · {u.source === 'ldap' ? 'AD' : 'local'}
                    {u.last_login && ` · vu le ${new Date(u.last_login).toLocaleDateString('fr-FR')}`}
                  </div>
                </div>
                {u.mfa_enabled && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2 py-0.5 text-xs font-medium text-sage"
                    title="Double authentification activée"
                  >
                    <ShieldCheck className="size-3.5" /> 2FA
                  </span>
                )}
                {u.is_admin && (
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">admin</span>
                )}
                {u.mfa_enabled && (
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          `Réinitialiser la double authentification de ${u.display_name || u.username} ? Il devra la réactiver (téléphone perdu, par exemple).`,
                        )
                      )
                        reset.mutate(u.username)
                    }}
                    className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-red-600"
                    aria-label="Réinitialiser la double authentification"
                    title="Réinitialiser la double authentification"
                  >
                    <ShieldOff className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
        <a href="/api/admin/backup" download>
          <Button variant="secondary" className="w-full sm:w-auto">
            <DatabaseBackup className="size-4" /> Télécharger une sauvegarde
          </Button>
        </a>
      </div>
    </Section>
  )
}

function AppVersion() {
  const server = useQuery({
    queryKey: ['version'],
    queryFn: () => api<{ version: string; commit: string; built_at: string | null }>('/api/version'),
    staleTime: 0,
  })
  const [busy, setBusy] = useState(false)
  return (
    <Section
      icon={<RefreshCw className="size-5" />}
      title="Application"
      desc="L’appli se met à jour toute seule. Si elle semble bloquée sur une ancienne version, forcez la mise à jour : vos données restent sur le téléphone."
    >
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-3">
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-medium">
            Version <span className="tabular-nums">{server.data?.version ?? '…'}</span>
          </div>
          <div className="text-xs text-muted" title={`Interface ${BUILD_ID || 'dev'}`}>
            {[
              server.data?.built_at &&
                `du ${new Date(server.data.built_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`,
              server.data?.commit,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={() => {
            setBusy(true)
            void forceUpdate()
          }}
        >
          <RefreshCw className="size-4" /> Forcer la mise à jour
        </Button>
      </div>
    </Section>
  )
}

export default function SettingsPage() {
  const { user } = useAuth()
  const logout = useLogout()
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Réglages" />
      <div className="flex flex-col gap-4">
        <section className="animate-pop flex items-center gap-4 rounded-[28px] bg-surface p-5 shadow-soft sm:p-7">
          <div className="flex size-14 items-center justify-center rounded-full bg-sage-soft text-xl font-semibold text-sage">
            {(user?.display_name || user?.username || '?').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-display truncate text-xl font-semibold">{user?.display_name || user?.username}</div>
            <div className="truncate text-sm text-muted">
              {user?.email || user?.username} · {user?.source === 'ldap' ? 'Active Directory' : 'Compte local'}
            </div>
          </div>
          <Button variant="secondary" onClick={() => logout()}>
            <LogOut className="size-4" /> <span className="hidden sm:inline">Déconnexion</span>
          </Button>
        </section>

        <Security />

        <HouseSettings />

        <PetsSettings />

        <div id="magasins" className="scroll-mt-20">
          <Section
            icon={<Store className="size-5" />}
            title="Magasins"
            desc="Pour trier la liste de courses. L’appli retient le magasin de chaque ingrédient."
          >
            <StoresManager />
          </Section>
        </div>

        <Section
          icon={<Smartphone className="size-5" />}
          title="Sur l’iPhone"
          desc="Installez l’application sur l’écran d’accueil, comme une vraie app."
        >
          <ol className="flex flex-col gap-3 text-sm">
            <li className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold">
                1
              </span>
              Ouvrez cette page dans <b>Safari</b>
            </li>
            <li className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold">
                2
              </span>
              Touchez <Share className="inline size-4 text-accent" /> <b>Partager</b>
            </li>
            <li className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold">
                3
              </span>
              Choisissez <SquarePlus className="inline size-4 text-accent" /> <b>Sur l’écran d’accueil</b>
            </li>
          </ol>
        </Section>

        <AppVersion />

        <Integrations />

        <Section
          icon={<CalendarDays className="size-5" />}
          title="Exporter mes recettes"
          desc="Toutes vos recettes au format JSON, réimportable à tout moment."
        >
          <a href="/api/recipes/export" download="recettes.json">
            <Button variant="secondary">
              <Download className="size-4" /> Exporter (JSON)
            </Button>
          </a>
        </Section>

        {user?.is_admin && <Admin />}
      </div>
    </div>
  )
}
