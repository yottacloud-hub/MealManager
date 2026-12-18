import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowLeft, CheckCircle2, FileJson, Link2, Loader2, Sparkles, XCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Button, IconButton, Textarea, useToast } from '../components/ui'
import { api, type Recipe, type RecipeSummary } from '../lib/api'

type Job = { url: string; status: 'pending' | 'ok' | 'error'; message?: string; recipe?: Recipe }

const SITES = ['Marmiton', '750g', 'Cuisine AZ', 'Jow', 'Ricardo', 'Journal des Femmes', 'Cuisine Actuelle', 'Elle à table', 'BBC Good Food', '+ 500 autres']

export default function ImportPage() {
  const [params] = useSearchParams()
  const [text, setText] = useState(params.get('url') ?? '')
  const [jobs, setJobs] = useState<Job[]>([])
  const [running, setRunning] = useState(false)
  const [json, setJson] = useState('')
  const [showJson, setShowJson] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  const toast = useToast()
  const started = useRef(false)

  async function run(input = text) {
    const urls = [...new Set(input.split(/\s+/).filter((u) => /^https?:\/\//.test(u)))]
    if (!urls.length) {
      toast('Collez au moins un lien http(s)', 'error')
      return
    }
    setRunning(true)
    const list: Job[] = urls.map((url) => ({ url, status: 'pending' }))
    setJobs([...list])
    for (let i = 0; i < list.length; i++) {
      try {
        list[i].recipe = await api<Recipe>('/api/recipes/import/url', { method: 'POST', json: { url: list[i].url } })
        list[i].status = 'ok'
      } catch (e) {
        list[i].status = 'error'
        list[i].message = (e as Error).message
      }
      setJobs([...list])
    }
    setRunning(false)
    qc.invalidateQueries({ queryKey: ['recipes'] })
    const ok = list.filter((j) => j.status === 'ok')
    if (list.length === 1 && ok.length === 1) nav(`/recettes/${ok[0].recipe!.id}`)
    else if (ok.length) setText('')
  }

  // Lien direct /recettes/importer?url=… (raccourci iOS « Partager »)
  useEffect(() => {
    if (params.get('url') && !started.current) {
      started.current = true
      run(params.get('url')!)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const importJson = useMutation({
    mutationFn: () => api<RecipeSummary[]>('/api/recipes/import/json', { method: 'POST', json: { json_text: json } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['recipes'] })
      toast(`${r.length} recette${r.length > 1 ? 's' : ''} importée${r.length > 1 ? 's' : ''}`)
      nav('/recettes')
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })

  return (
    <div className="animate-pop mx-auto max-w-2xl">
      <div className="mb-6 flex items-center gap-2">
        <IconButton label="Retour" onClick={() => nav('/recettes')} className="-ml-2">
          <ArrowLeft className="size-5" />
        </IconButton>
        <h1 className="font-display text-3xl font-semibold">Importer</h1>
      </div>

      <section className="rounded-[32px] bg-surface p-5 shadow-soft sm:p-7">
        <div className="mb-5 flex items-start gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <Link2 className="size-6" />
          </div>
          <div>
            <h2 className="font-display text-xl font-semibold">Depuis un site de recettes</h2>
            <p className="text-sm text-muted">
              Collez un ou plusieurs liens (un par ligne). Photo, ingrédients et étapes sont récupérés automatiquement.
            </p>
          </div>
        </div>
        <Textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="https://www.marmiton.org/recettes/recette_quiche-lorraine_30283.aspx"
          className="min-h-28 font-mono text-sm"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run()
          }}
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {SITES.map((s) => (
              <span key={s} className="rounded-full bg-surface-2 px-2.5 py-1 text-xs text-muted">
                {s}
              </span>
            ))}
          </div>
          <Button size="lg" onClick={() => run()} loading={running} className="w-full sm:w-auto">
            <Sparkles className="size-4" /> Importer
          </Button>
        </div>

        {jobs.length > 0 && (
          <ul className="mt-6 flex flex-col gap-2 border-t border-line pt-5">
            {jobs.map((j) => (
              <li key={j.url} className="flex items-center gap-3 rounded-2xl bg-surface-2/60 px-3 py-2.5 text-sm">
                {j.status === 'pending' && <Loader2 className="size-5 shrink-0 animate-spin text-muted" />}
                {j.status === 'ok' && <CheckCircle2 className="size-5 shrink-0 text-sage" />}
                {j.status === 'error' && <XCircle className="size-5 shrink-0 text-red-500" />}
                <div className="min-w-0 flex-1">
                  {j.recipe ? (
                    <Link to={`/recettes/${j.recipe.id}`} className="font-medium hover:underline">
                      {j.recipe.name}
                    </Link>
                  ) : (
                    <div className="truncate text-muted">{j.url}</div>
                  )}
                  {j.message && <div className="text-xs text-red-600 dark:text-red-400">{j.message}</div>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-4 rounded-[32px] bg-surface p-5 shadow-soft sm:p-7">
        <button onClick={() => setShowJson(!showJson)} className="flex w-full items-start gap-4 text-left">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-sage-soft text-sage">
            <FileJson className="size-6" />
          </div>
          <div>
            <h2 className="font-display text-xl font-semibold">Depuis un fichier JSON</h2>
            <p className="text-sm text-muted">Format schema.org Recipe ou export MealManager (sauvegarde, migration).</p>
          </div>
        </button>
        <div className={clsx('mt-5', !showJson && 'hidden')}>
          <input
            type="file"
            accept="application/json,.json"
            className="mb-3 block w-full text-sm text-muted file:mr-3 file:rounded-full file:border-0 file:bg-surface-2 file:px-4 file:py-2 file:font-medium file:text-ink"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (file) setJson(await file.text())
            }}
          />
          <Textarea value={json} onChange={(e) => setJson(e.target.value)} className="min-h-40 font-mono text-xs" placeholder='{"@type": "Recipe", "name": "…"}' />
          <div className="mt-3 flex justify-end">
            <Button variant="secondary" onClick={() => importJson.mutate()} loading={importJson.isPending} disabled={!json.trim()}>
              Importer le JSON
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
