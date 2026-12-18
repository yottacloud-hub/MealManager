import { Check, Copy, Download, ShieldCheck } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState, type FormEvent } from 'react'
import { api, type User } from '../lib/api'
import { Button, Input, Spinner } from './ui'

/** Champ de saisie d'un code à 6 chiffres (ou d'un code de secours). */
export function CodeInput({
  value,
  onChange,
  recovery,
  autoFocus = true,
}: {
  value: string
  onChange: (v: string) => void
  recovery?: boolean
  autoFocus?: boolean
}) {
  return (
    <Input
      autoFocus={autoFocus}
      value={value}
      onChange={(e) =>
        onChange(recovery ? e.target.value.toUpperCase().slice(0, 11) : e.target.value.replace(/\D/g, '').slice(0, 6))
      }
      inputMode={recovery ? 'text' : 'numeric'}
      autoComplete={recovery ? 'off' : 'one-time-code'}
      autoCapitalize="characters"
      autoCorrect="off"
      spellCheck={false}
      placeholder={recovery ? 'XXXXX-XXXXX' : '123 456'}
      className="h-14 text-center font-mono text-2xl tracking-[0.3em]"
      required
    />
  )
}

/** Activation : QR code à scanner puis vérification d'un premier code. */
export function MfaEnroll({ mfaToken, onDone }: { mfaToken?: string; onDone: (codes: string[], user?: User) => void }) {
  const [setup, setSetup] = useState<{
    secret: string
    uri: string
    qr: string
  } | null>(null)
  const [error, setError] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [showSecret, setShowSecret] = useState(false)

  useEffect(() => {
    let alive = true
    api<{ secret: string; uri: string }>('/api/auth/mfa/setup', {
      method: 'POST',
      json: { mfa_token: mfaToken },
    })
      .then(async (s) => {
        const svg = await QRCode.toString(s.uri, {
          type: 'svg',
          margin: 1,
          errorCorrectionLevel: 'M',
        })
        if (alive)
          setSetup({
            ...s,
            qr: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
          })
      })
      .catch((e) => alive && setError((e as Error).message))
    return () => {
      alive = false
    }
  }, [mfaToken])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await api<{ recovery_codes: string[]; user?: User }>('/api/auth/mfa/enable', {
        method: 'POST',
        json: { code, mfa_token: mfaToken },
      })
      onDone(r.recovery_codes, r.user)
    } catch (err) {
      setError((err as Error).message)
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  if (!setup && !error) return <Spinner className="mx-auto my-10" />
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <ol className="flex flex-col gap-1 text-sm text-muted">
        <li>
          <b className="text-ink">1.</b> Ouvrez votre application d’authentification (Google Authenticator, Microsoft
          Authenticator, 1Password, l’app Mots de passe de l’iPhone…).
        </li>
        <li>
          <b className="text-ink">2.</b> Scannez ce QR code.
        </li>
        <li>
          <b className="text-ink">3.</b> Saisissez le code à 6 chiffres affiché.
        </li>
      </ol>
      {setup && (
        <div className="flex flex-col items-center gap-2">
          <img src={setup.qr} alt="QR code à scanner" className="size-48 rounded-2xl bg-white p-2 shadow-soft" />
          <a href={setup.uri} className="text-xs font-medium text-accent sm:hidden">
            Ouvrir dans l’app d’authentification
          </a>
          <button type="button" onClick={() => setShowSecret((v) => !v)} className="text-xs text-muted underline">
            {showSecret ? 'Masquer la clé' : 'Impossible de scanner ? Afficher la clé'}
          </button>
          {showSecret && (
            <code className="rounded-xl bg-surface-2 px-3 py-2 font-mono text-sm break-all select-all">
              {setup.secret.match(/.{1,4}/g)?.join(' ')}
            </code>
          )}
        </div>
      )}
      <CodeInput value={code} onChange={setCode} autoFocus={false} />
      {error && <ErrorBox>{error}</ErrorBox>}
      <Button type="submit" size="lg" loading={busy} disabled={!setup || code.length !== 6}>
        <ShieldCheck className="size-4.5" /> Activer
      </Button>
    </form>
  )
}

/** Affichage unique des codes de secours. */
export function RecoveryCodes({
  codes,
  onClose,
  closeLabel = 'J’ai noté mes codes',
}: {
  codes: string[]
  onClose: () => void
  closeLabel?: string
}) {
  const [copied, setCopied] = useState(false)
  const text = codes.join('\n')
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([`MealManager – codes de secours\n\n${text}\n`], {
        type: 'text/plain',
      }),
    )
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: 'mealmanager-codes-secours.txt',
    })
    a.click()
    URL.revokeObjectURL(url)
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Si vous perdez votre téléphone, chacun de ces codes permet <b className="text-ink">une seule</b> connexion.
        Gardez-les en lieu sûr : ils ne seront plus affichés.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-2xl bg-surface-2/70 p-4 font-mono text-[15px]">
        {codes.map((c) => (
          <li key={c} className="text-center select-all">
            {c}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="flex-1"
          onClick={async () => {
            await navigator.clipboard?.writeText(text)
            setCopied(true)
          }}
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copiés' : 'Copier'}
        </Button>
        <Button variant="secondary" className="flex-1" onClick={download}>
          <Download className="size-4" /> Télécharger
        </Button>
      </div>
      <Button size="lg" onClick={onClose}>
        {closeLabel}
      </Button>
    </div>
  )
}

export function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="animate-pop rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
      {children}
    </div>
  )
}
