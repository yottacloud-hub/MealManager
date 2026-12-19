import clsx from 'clsx'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, CalendarDays, CloudOff, LogOut, RefreshCw, Settings, ShoppingBasket } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { ErrorBoundary } from './ErrorBoundary'
import { useAuth, useAppSettings } from '../lib/auth'
import { startOfWeek } from '../lib/dates'
import { useOnline, usePendingCount } from '../lib/offline'
import { prefetchForOffline } from '../lib/queries'
import { reload, useUpdateReady } from '../lib/update'

const NAV = [
  { to: '/', label: 'Semaine', icon: CalendarDays, end: true },
  { to: '/recettes', label: 'Recettes', icon: BookOpen },
  { to: '/courses', label: 'Courses', icon: ShoppingBasket },
  { to: '/reglages', label: 'Réglages', icon: Settings },
]

export function Logo({ className }: { className?: string }) {
  return <img src="/favicon.svg" alt="" className={clsx('size-9 rounded-[11px] shadow-sm', className)} />
}

export function useLogout() {
  const { logout } = useAuth()
  const nav = useNavigate()
  return async () => {
    await logout()
    nav('/connexion', { replace: true })
  }
}

/** « Hors ligne · 2 en attente » / « Synchronisation… » */
export function SyncBadge({ className }: { className?: string }) {
  const online = useOnline()
  const pending = usePendingCount()
  if (online && !pending) return null
  return (
    <div
      role="status"
      className={clsx(
        'animate-pop inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
        online ? 'bg-sage-soft text-sage' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
        className,
      )}
    >
      {online ? <RefreshCw className="size-3.5 animate-spin" /> : <CloudOff className="size-3.5" />}
      {online ? 'Synchronisation…' : 'Hors ligne'}
      {!online && pending > 0 && (
        <span className="opacity-80">
          · {pending}
          <span className="hidden sm:inline"> en attente</span>
        </span>
      )}
    </div>
  )
}

/** Garde une copie à jour des données sur l'appareil (au plus toutes les 10 min) */
function useOfflinePrefetch() {
  const qc = useQueryClient()
  const online = useOnline()
  const settings = useAppSettings()
  useEffect(() => {
    if (!online || !settings.data) return
    const last = Number(sessionStorage.getItem('mm.prefetch') || 0)
    if (Date.now() - last < 10 * 60_000) return
    sessionStorage.setItem('mm.prefetch', String(Date.now()))
    prefetchForOffline(qc, startOfWeek(new Date(), settings.data.week_start)).catch(() =>
      sessionStorage.removeItem('mm.prefetch'),
    )
  }, [online, settings.data, qc])
}

function initial(name?: string) {
  return (name || '?').slice(0, 1).toUpperCase()
}

/** Avatar + menu (en-tête mobile) */
/** Version de l'appli (renseignée à la construction de l'image) */
function useAppVersion() {
  const v = useQuery({
    queryKey: ['version'],
    queryFn: () => api<{ version: string; commit?: string; built_at?: string | null }>('/api/version'),
    staleTime: 5 * 60_000,
  })
  return v.data?.version
}

function VersionTag({ className }: { className?: string }) {
  const version = useAppVersion()
  if (!version) return null
  return (
    <Link
      to="/reglages"
      title="Version de l’application"
      className={clsx('inline-block text-xs text-muted tabular-nums hover:text-ink', className)}
    >
      MealManager {version === 'dev' ? 'dev' : `v${version}`}
    </Link>
  )
}

function UserMenu() {
  const { user } = useAuth()
  const logout = useLogout()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-label="Mon compte"
        className="flex size-9 items-center justify-center rounded-full bg-sage-soft text-sm font-semibold text-sage active:scale-95"
      >
        {initial(user?.display_name || user?.username)}
      </button>
      {open && (
        <div className="animate-pop absolute top-11 right-0 z-50 w-60 overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
          <div className="border-b border-line px-4 py-3">
            <VersionTag className="mb-1" />
            <div className="truncate text-sm font-medium">{user?.display_name || user?.username}</div>
            <div className="truncate text-xs text-muted">{user?.email || user?.username}</div>
          </div>
          <button
            onClick={logout}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm font-medium text-red-600 hover:bg-surface-2 dark:text-red-400"
          >
            <LogOut className="size-4" /> Se déconnecter
          </button>
        </div>
      )}
    </div>
  )
}

/** Nouvelle version téléchargée : rechargée à la mise en arrière-plan, ou tout de suite ici */
function UpdateBanner() {
  const ready = useUpdateReady()
  if (!ready) return null
  return (
    <button
      onClick={() => void reload()}
      className="animate-pop fixed bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] left-1/2 z-50 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-medium whitespace-nowrap text-bg shadow-lg lg:bottom-6 [.mm-bulk_&]:bottom-[calc(env(safe-area-inset-bottom)+14rem)] lg:[.mm-bulk_&]:bottom-36"
    >
      <RefreshCw className="size-4" /> Nouvelle version · Mettre à jour
    </button>
  )
}

export default function Layout() {
  const location = useLocation()
  const { user } = useAuth()
  const logout = useLogout()
  useOfflinePrefetch()
  const settings = useAppSettings()
  return (
    <div className="min-h-dvh lg:flex">
      <UpdateBanner />
      {/* Barre latérale (ordinateur) */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line/70 px-4 py-6 lg:flex">
        <div className="mb-8 flex items-center gap-3 px-2">
          <Logo />
          <div className="leading-tight">
            <div className="font-display text-lg font-semibold">MealManager</div>
            <div className="text-xs text-muted">{settings.data?.household_name ?? ' '}</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                clsx(
                  'flex h-11 items-center gap-3 rounded-2xl px-3 text-[15px] font-medium transition',
                  isActive ? 'bg-surface text-ink shadow-soft' : 'text-muted hover:bg-surface/60 hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={clsx('size-5', isActive && 'text-accent')} strokeWidth={isActive ? 2.2 : 1.8} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto">
          <SyncBadge className="mb-3 ml-2" />
          <VersionTag className="mb-1 ml-2" />
          <div className="flex items-center gap-3 rounded-2xl py-2 pl-2">
            <div className="flex size-9 items-center justify-center rounded-full bg-sage-soft text-sm font-semibold text-sage">
              {(user?.display_name || user?.username || '?').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 text-sm leading-tight">
              <div className="truncate font-medium">{user?.display_name || user?.username}</div>
              <div className="truncate text-xs text-muted">{user?.is_admin ? 'Administrateur' : 'Membre'}</div>
            </div>
            <button
              onClick={logout}
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="ml-auto flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-red-600"
            >
              <LogOut className="size-[18px]" />
            </button>
          </div>
        </div>
      </aside>

      <header className="pt-safe sticky top-0 z-30 border-b border-line/60 bg-bg/85 backdrop-blur-xl lg:hidden">
        <div className="flex h-14 items-center justify-between px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo className="size-8 shrink-0 rounded-[10px]" />
            <span className="font-display truncate text-lg font-semibold">MealManager</span>
          </div>
          <div className="flex items-center gap-2">
            <SyncBadge />
            <UserMenu />
          </div>
        </div>
      </header>

      <main className="min-w-0 flex-1 pb-28 lg:pt-safe lg:pb-12">
        <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 lg:px-10 lg:pt-10">
          <ErrorBoundary key={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </div>
      </main>

      {/* Barre d'onglets (mobile / iPhone) */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-bg/85 backdrop-blur-xl lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-4">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                clsx(
                  'flex flex-col items-center gap-1 pt-2.5 pb-2 text-[11px] font-medium transition',
                  isActive ? 'text-accent' : 'text-muted',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="size-6" strokeWidth={isActive ? 2.2 : 1.7} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 lg:mb-8">
      <div className="min-w-0">
        {subtitle && <div className="mb-1 text-sm font-medium text-muted">{subtitle}</div>}
        <h1 className="font-display text-[32px] leading-tight font-semibold sm:text-4xl">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
