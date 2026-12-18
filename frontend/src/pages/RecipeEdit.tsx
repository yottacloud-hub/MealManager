import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ImagePlus, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DifficultyPicker } from '../components/difficulty'
import { TagsInput } from '../components/TagsInput'
import { ChoicesEditor, fromDrafts, toDrafts, type GroupDraft } from '../components/ChoicesEditor'
import { IngredientsEditor, lookupStores, newRow, type IngredientRow } from '../components/IngredientsEditor'
import { Button, IconButton, Input, Label, PageLoader, RecipeImage, Textarea, useToast } from '../components/ui'
import { api, type Recipe, type RecipeInput } from '../lib/api'

const EMPTY: RecipeInput = {
  name: '',
  description: '',
  image: '',
  source_url: '',
  servings: '',
  prep_time: null,
  cook_time: null,
  total_time: null,
  ingredients: [],
  instructions: [],
  tags: [],
  notes: '',
  rating: 0,
  difficulty: null,
  favorite: false,
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-[28px] bg-surface p-5 shadow-soft sm:p-6">
      <h2 className="font-display mb-4 text-xl font-semibold">{title}</h2>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  )
}

export default function RecipeEdit() {
  const { id } = useParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const existing = useQuery({
    queryKey: ['recipe', id],
    queryFn: () => api<Recipe>(`/api/recipes/${id}`),
    enabled: !!id,
  })
  const [f, setF] = useState<RecipeInput>(EMPTY)
  const [rows, setRows] = useState<IngredientRow[]>(() => [newRow()])
  const [groups, setGroups] = useState<GroupDraft[]>([])
  const [steps, setSteps] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    if (existing.data) {
      setF(existing.data)
      const ings = existing.data.ingredients
      const loaded = ings.length ? ings.map((t) => newRow(t)) : [newRow()]
      setRows(loaded)
      // magasins retenus (hors ligne : laissés « inchangés »)
      lookupStores(ings).then((st) => {
        if (st)
          setRows((cur) =>
            cur.map((r) =>
              r.store === null && loaded.some((l) => l.key === r.key)
                ? { ...r, store: st[loaded.findIndex((l) => l.key === r.key)] }
                : r,
            ),
          )
      })
      // ingrédients au choix, avec leurs magasins retenus
      const drafts = toDrafts(existing.data.choices)
      setGroups(drafts)
      const optRows = drafts.flatMap((g) => g.options.flatMap((o) => o.rows))
      lookupStores(optRows.map((r) => r.text)).then((st) => {
        if (!st) return
        const byKey = new Map(optRows.map((r, i) => [r.key, st[i]]))
        setGroups((gs) =>
          gs.map((g) => ({
            ...g,
            options: g.options.map((o) => ({
              ...o,
              rows: o.rows.map((r) => (r.store === null && byKey.has(r.key) ? { ...r, store: byKey.get(r.key)! } : r)),
            })),
          })),
        )
      })
      setSteps(existing.data.instructions.join('\n\n'))
      setTags(existing.data.tags)
    }
  }, [existing.data])

  const set = <K extends keyof RecipeInput>(k: K, v: RecipeInput[K]) => setF((x) => ({ ...x, [k]: v }))
  const num = (v: string) => (v === '' ? null : Math.max(0, parseInt(v, 10) || 0))

  const save = useMutation({
    mutationFn: () => {
      const body: RecipeInput & { ingredient_stores: (number | null)[]; choice_stores: (number | null)[][][] } = {
        ...f,
        ...fromDrafts(groups),
        ingredients: rows.map((r) => r.text),
        // 0 = aucun magasin, null = inchangé
        ingredient_stores: rows.map((r) => r.store),
        instructions: (/\n\s*\n/.test(steps) ? steps.split(/\n\s*\n/) : steps.split('\n')).map((s) =>
          s.replace(/\s*\n\s*/g, ' ').trim(),
        ),
        tags,
      }
      return id
        ? api<Recipe>(`/api/recipes/${id}`, { method: 'PUT', json: body })
        : api<Recipe>('/api/recipes', { method: 'POST', json: body })
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['recipes'] })
      qc.setQueryData(['recipe', String(r.id)], r)
      toast('Recette enregistrée')
      nav(`/recettes/${r.id}`, { replace: true })
    },
    onError: (e) => toast((e as Error).message, 'error'),
  })

  async function upload(file: File) {
    setUploading(true)
    try {
      const fd = new FormData()
      // nom neutre : le nom d'origine n'est pas utilisé, et ses caractères (' " = ;)
      // déclenchent les règles WAF 920120/920121 du reverse proxy
      const ext = (file.type.split('/')[1] || 'jpg').replace(/[^a-z0-9]/gi, '')
      fd.append('file', file, `photo.${ext}`)
      const { image } = await api<{ image: string }>('/api/recipes/images', { method: 'POST', body: fd })
      set('image', image)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setUploading(false)
    }
  }

  if (id && existing.isLoading) return <PageLoader />

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        save.mutate()
      }}
      className="animate-pop mx-auto max-w-3xl"
    >
      <div className="mb-6 flex items-center gap-2">
        <IconButton type="button" label="Retour" onClick={() => nav(-1)} className="-ml-2">
          <ArrowLeft className="size-5" />
        </IconButton>
        <h1 className="font-display flex-1 text-3xl font-semibold">
          {id ? 'Modifier la recette' : 'Nouvelle recette'}
        </h1>
      </div>

      <div className="flex flex-col gap-4">
        <Card title="L’essentiel">
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="group relative block size-36 overflow-hidden rounded-3xl sm:size-40"
              >
                {f.image ? (
                  <RecipeImage image={f.image} name={f.name} className="size-full" />
                ) : (
                  <div className="flex size-full flex-col items-center justify-center gap-2 border-2 border-dashed border-line text-sm text-muted transition group-hover:border-accent/50 group-hover:text-accent">
                    <ImagePlus className="size-6" />
                    {uploading ? 'Envoi…' : 'Ajouter une photo'}
                  </div>
                )}
              </button>
              {f.image && (
                <button
                  type="button"
                  aria-label="Retirer la photo"
                  onClick={() => set('image', '')}
                  className="absolute -top-2 -right-2 flex size-8 items-center justify-center rounded-full bg-ink text-bg shadow"
                >
                  <X className="size-4" />
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
              />
            </div>
            <div className="flex flex-1 flex-col gap-4">
              <label>
                <Label>Nom</Label>
                <Input
                  required
                  value={f.name}
                  onChange={(e) => set('name', e.target.value)}
                  placeholder="Blanquette de veau"
                />
              </label>
              <label>
                <Label>Description</Label>
                <Textarea
                  value={f.description}
                  onChange={(e) => set('description', e.target.value)}
                  className="min-h-20"
                  placeholder="La recette de grand-mère, parfaite le dimanche."
                />
              </label>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label>
              <Label>Portions</Label>
              <Input value={f.servings} onChange={(e) => set('servings', e.target.value)} placeholder="4 personnes" />
            </label>
            <label>
              <Label hint="min">Préparation</Label>
              <Input
                inputMode="numeric"
                value={f.prep_time ?? ''}
                onChange={(e) => set('prep_time', num(e.target.value))}
              />
            </label>
            <label>
              <Label hint="min">Cuisson</Label>
              <Input
                inputMode="numeric"
                value={f.cook_time ?? ''}
                onChange={(e) => set('cook_time', num(e.target.value))}
              />
            </label>
            <label>
              <Label hint="min">Total</Label>
              <Input
                inputMode="numeric"
                value={f.total_time ?? ''}
                onChange={(e) => set('total_time', num(e.target.value))}
                placeholder={String((f.prep_time ?? 0) + (f.cook_time ?? 0) || '')}
              />
            </label>
          </div>
          <div>
            <Label>Difficulté</Label>
            <DifficultyPicker value={f.difficulty ?? null} onChange={(v) => set('difficulty', v)} />
          </div>
          <div>
            <Label hint="choisissez ou créez">Catégories</Label>
            <TagsInput value={tags} onChange={setTags} />
          </div>
        </Card>

        <Card title="Ingrédients">
          <IngredientsEditor rows={rows} onChange={setRows} />
          <div className="mt-2 border-t border-line pt-4">
            <Label hint="demandé à l’ajout au menu">Au choix</Label>
            <ChoicesEditor groups={groups} onChange={setGroups} />
          </div>
        </Card>

        <Card title="Préparation">
          <label>
            <Label hint="une étape par paragraphe">Étapes</Label>
            <Textarea
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              className="min-h-64"
              placeholder={'Couper la viande en morceaux…\n\nFaire revenir avec l’oignon…'}
            />
          </label>
          <label>
            <Label>Notes</Label>
            <Textarea
              value={f.notes}
              onChange={(e) => set('notes', e.target.value)}
              className="min-h-20"
              placeholder="Astuces, variantes…"
            />
          </label>
          <label>
            <Label>Source</Label>
            <Input
              type="url"
              value={f.source_url}
              onChange={(e) => set('source_url', e.target.value)}
              placeholder="https://…"
            />
          </label>
        </Card>
      </div>

      <div className="pb-safe sticky bottom-20 z-10 mt-6 flex justify-end gap-2 lg:bottom-6">
        <Button type="button" variant="secondary" size="lg" onClick={() => nav(-1)} className="shadow-soft">
          Annuler
        </Button>
        <Button type="submit" size="lg" loading={save.isPending} className="shadow-lg">
          Enregistrer
        </Button>
      </div>
    </form>
  )
}
