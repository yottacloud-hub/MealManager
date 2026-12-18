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
  PlugZap,
  Plus,
  Server,
  Share,
  Smartphone,
  SquarePlus,
  Store,
  Trash2,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { PageHeader, useLogout } from '../components/Layout'
import { StoresManager } from '../components/stores'
import { Button, Input, Label, useToast } from '../components/ui'
import { api, type ApiToken, type AppSettings, type Slot } from '../lib/api'
import { useAppSettings, useAuth } from '../lib/auth'
import { SLOT_LONG } from '../lib/dates'

function Section({ icon, title, desc, children }: { icon: ReactNode; title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="animate-pop rounded-[28px] bg-surface p-5 shadow-soft sm:p-7">
      <div className="mb-5 flex items-start gap-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-ink/80">{icon}</div>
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
    save.mutate({ slots: s.slots.includes(slot) ? s.slots.filter((x) => x !== slot) : [...s.slots, slot] })

  return (
    <Section icon={<Home className="size-5" />} title="La maison" desc={disabled ? 'Modifiable par un administrateur.' : undefined}>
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

function Integrations() {
  const qc = useQueryClient()
  const toast = useToast()
  const tokens = useQuery({ queryKey: ['tokens'], queryFn: () => api<ApiToken[]>('/api/tokens') })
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

  return (
    <Section
      icon={<PlugZap className="size-5" />}
      title="Home Assistant & calendrier"
      desc="Affichez le menu sur votre tableau de bord ou dans le Calendrier de l’iPhone."
    >
      <div className="flex flex-col gap-5">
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
                      {t.last_used ? `utilisé le ${new Date(t.last_used).toLocaleDateString('fr-FR')}` : 'jamais utilisé'}
                    </div>
                  </div>
                  <button onClick={() => del.mutate(t.id)} className="rounded-full p-2 text-muted hover:bg-surface hover:text-red-600" aria-label="Révoquer">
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
        <CopyBlock label="Capteur Home Assistant" value={haYaml} />
        <CopyBlock label="Abonnement calendrier (iPhone, Google, Home Assistant)" value={`${origin}/api/integrations/calendar.ics?token=${tok}`} />
        <p className="text-xs text-muted">
          Sur iPhone : Réglages › Calendrier › Comptes › Ajouter un compte › Autre › S’abonner à un calendrier.
        </p>
      </div>
    </Section>
  )
}

function Admin() {
  const toast = useToast()
  const info = useQuery({
    queryKey: ['admin-info'],
    queryFn: () =>
      api<{
        version: string
        ldap_enabled: boolean
        ldap_url: string
        users: { username: string; display_name: string; is_admin: boolean; source: string; last_login: string | null }[]
      }>('/api/admin/info'),
  })
  const test = useMutation({
    mutationFn: () => api<{ ok: boolean; message: string }>('/api/admin/ldap-test', { method: 'POST' }),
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
            <div className="truncate text-xs text-muted">{info.data.ldap_url || 'Configurez LDAP_* dans le fichier .env'}</div>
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
                {u.is_admin && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">admin</span>}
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

        <HouseSettings />

        <div id="magasins" className="scroll-mt-20">
          <Section icon={<Store className="size-5" />} title="Magasins" desc="Pour trier la liste de courses. L’appli retient le magasin de chaque ingrédient.">
            <StoresManager />
          </Section>
        </div>

        <Section icon={<Smartphone className="size-5" />} title="Sur l’iPhone" desc="Installez l’application sur l’écran d’accueil, comme une vraie app.">
          <ol className="flex flex-col gap-3 text-sm">
            <li className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold">1</span>
              Ouvrez cette page dans <b>Safari</b>
            </li>
            <li className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold">2</span>
              Touchez <Share className="inline size-4 text-accent" /> <b>Partager</b>
            </li>
            <li className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold">3</span>
              Choisissez <SquarePlus className="inline size-4 text-accent" /> <b>Sur l’écran d’accueil</b>
            </li>
          </ol>
        </Section>

        <Integrations />

        <Section icon={<CalendarDays className="size-5" />} title="Exporter mes recettes" desc="Toutes vos recettes au format JSON, réimportable à tout moment.">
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
