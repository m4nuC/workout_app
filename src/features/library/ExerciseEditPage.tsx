import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { addMedia, createExercise, deleteExercise, deleteMedia, getExercise, listMedia, listSetLogsForExercise, updateExercise, useCategories, useExercises, useMedia } from '@/db'
import { TRACKING_MODES, type Exercise, type TrackingMode } from '@/domain/types'
import { newId } from '@/domain/workout'
import { Button, Chip, ConfirmDialog, EmptyState, Input, NumberStepper, Page, Select, Switch, TextArea } from '@/ui'
import { addTags, allTags, categoryOptions, moveItem, normalizeVideoUrl, parseTags, youTubeEmbedUrl } from './logic'
import { addMediaFiles, prepareMediaBlob, saveMediaOrder } from './media'
import { MediaEditor, type MediaItem } from './MediaGallery'
import { VideoLink } from './VideoLink'

interface Draft {
  name: string
  category: string
  mode: TrackingMode
  description: string
  tags: string[]
  videoUrl: string
  maxWeightKg: number | null
  loadIncrementKg: number
  perSide: boolean
}

const emptyDraft: Draft = {
  name: '',
  category: 'Strength',
  mode: 'weighted',
  description: '',
  tags: [],
  videoUrl: '',
  maxWeightKg: null,
  loadIncrementKg: 2.5,
  perSide: false,
}

const toDraft = (e: Exercise): Draft => ({
  name: e.name,
  category: e.category,
  mode: e.mode,
  description: e.description,
  tags: e.tags,
  videoUrl: e.videoUrl ?? '',
  maxWeightKg: e.maxWeightKg,
  loadIncrementKg: e.loadIncrementKg,
  perSide: e.perSide,
})

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export default function ExerciseEditPage() {
  const { exerciseId = 'new' } = useParams()
  const isNew = exerciseId === 'new'
  const navigate = useNavigate()
  // null = not found (or deleted); undefined = loading
  const existing = useLiveQuery(async () => (isNew ? null : ((await getExercise(exerciseId)) ?? null)), [exerciseId, isNew])
  const hasHistory = useLiveQuery(async () => (isNew ? false : (await listSetLogsForExercise(exerciseId)).length > 0), [exerciseId, isNew], false)
  const configured = useCategories()
  const exercises = useExercises()
  const storedMedia = useMedia(isNew ? null : exerciseId)

  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const loadedFor = useRef<string | null>(null)
  useEffect(() => {
    if (existing && loadedFor.current !== existing.id) {
      loadedFor.current = existing.id
      setDraft(toDraft(existing))
    }
  }, [existing])

  const [pending, setPending] = useState<MediaItem[]>([])
  const [tagText, setTagText] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [mediaToDelete, setMediaToDelete] = useState<MediaItem | null>(null)

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }))

  const nameError = submitted && !draft.name.trim() ? 'Give the exercise a name.' : undefined
  const sameName = draft.name.trim() && exercises?.some((e) => e.id !== exerciseId && e.name.trim().toLowerCase() === draft.name.trim().toLowerCase())
  const video = normalizeVideoUrl(draft.videoUrl)
  const videoError = video === undefined ? 'Not a valid link.' : undefined
  const knownTags = useMemo(() => allTags(exercises ?? []).filter((t) => !draft.tags.some((x) => x.toLowerCase() === t.toLowerCase())), [exercises, draft.tags])
  const categories = categoryOptions(configured, [draft.category])

  const commitTags = (text: string) => {
    const added = parseTags(text)
    if (added.length) set('tags', addTags(draft.tags, added))
    setTagText('')
  }

  const mediaItems: MediaItem[] = isNew ? pending : (storedMedia ?? []).map((m) => ({ id: m.id, kind: m.kind }))

  const onAddMedia = async (files: File[]) => {
    if (isNew) {
      const prepared = await Promise.all(files.map(prepareMediaBlob))
      setPending((p) => [...p, ...prepared.map((blob) => ({ id: newId(), kind: blob.type.startsWith('video/') ? ('video' as const) : ('image' as const), blob }))])
    } else {
      await addMediaFiles(exerciseId, files)
    }
  }
  const onMoveMedia = (from: number, to: number) => {
    if (isNew) setPending((p) => moveItem(p, from, to))
    else void saveMediaOrder(exerciseId, moveItem(mediaItems, from, to).map((m) => m.id))
  }
  const removeMedia = async (item: MediaItem) => {
    if (item.blob) setPending((p) => p.filter((x) => x.id !== item.id))
    else await deleteMedia(item.id)
  }

  const save = async (e?: FormEvent) => {
    e?.preventDefault()
    setSubmitted(true)
    if (!draft.name.trim() || video === undefined) return
    setSaving(true)
    const data = {
      name: draft.name.trim(),
      category: draft.category,
      mode: draft.mode,
      description: draft.description.trim(),
      tags: draft.tags,
      videoUrl: video,
      maxWeightKg: draft.maxWeightKg,
      loadIncrementKg: draft.loadIncrementKg > 0 ? draft.loadIncrementKg : 2.5,
      perSide: draft.perSide,
    }
    try {
      let id = exerciseId
      if (isNew) {
        id = (await createExercise(data)).id
        for (const item of pending) if (item.blob) await addMedia(id, item.blob)
      } else {
        await updateExercise(id, data)
      }
      navigate(`/library/${id}`, { replace: true })
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    setConfirmDelete(false)
    for (const m of await listMedia(exerciseId)) await deleteMedia(m.id)
    await deleteExercise(exerciseId)
    navigate('/library', { replace: true })
  }

  const backTo = isNew ? '/library' : `/library/${exerciseId}`

  if (!isNew && existing === null)
    return (
      <Page title="Exercise not found" back="/library">
        <EmptyState title="This exercise does not exist" message="It may have been deleted." />
      </Page>
    )
  if (!isNew && existing === undefined) return <Page title="Edit exercise" back={backTo} />

  return (
    <Page
      title={isNew ? 'New exercise' : 'Edit exercise'}
      subtitle={isNew ? undefined : existing?.name}
      back={backTo}
      actions={
        <Button onClick={() => void save()} disabled={saving}>
          Save
        </Button>
      }
    >
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
        <Section title="Basics">
          <Input
            label="Name"
            value={draft.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="e.g. Back Squat"
            error={nameError}
            hint={sameName ? 'Another exercise already has this name.' : undefined}
            autoFocus={isNew}
            enterKeyHint="done"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Category" value={draft.category} onChange={(v) => set('category', v)} options={categories.map((c) => ({ value: c, label: c }))} />
            <Select<TrackingMode>
              label="Tracking mode"
              value={draft.mode}
              onChange={(v) => set('mode', v)}
              options={TRACKING_MODES.map((m) => ({ value: m.id, label: m.label }))}
            />
          </div>
          {!isNew && hasHistory && existing && draft.mode !== existing.mode && (
            <p className="text-sm text-warn">This exercise has logged sets. Past results keep their original mode and may not appear in the chart.</p>
          )}

          {draft.mode === 'weighted' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <NumberStepper label="Max weight (1RM)" unit="kg" value={draft.maxWeightKg} onChange={(n) => set('maxWeightKg', n)} step={draft.loadIncrementKg || 2.5} min={0} />
                {draft.maxWeightKg != null && (
                  <button type="button" className="self-start text-sm text-muted underline" onClick={() => set('maxWeightKg', null)}>
                    Clear max weight
                  </button>
                )}
              </div>
              <NumberStepper label="Load increment" unit="kg" value={draft.loadIncrementKg} onChange={(n) => set('loadIncrementKg', n)} step={0.25} min={0.25} />
            </div>
          )}
          {draft.mode === 'hold' && <Switch label="Per side (left and right)" checked={draft.perSide} onChange={(v) => set('perSide', v)} />}
        </Section>

        <Section title="Description">
          <TextArea aria-label="Description" value={draft.description} onChange={(e) => set('description', e.target.value)} placeholder="Cues, setup, things to watch" rows={4} />
        </Section>

        <Section title="Tags & equipment">
          {draft.tags.length > 0 && (
            <div className="flex flex-wrap gap-2" aria-label="Tags">
              {draft.tags.map((t) => (
                <Chip key={t} onRemove={() => set('tags', draft.tags.filter((x) => x !== t))}>
                  {t}
                </Chip>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <Input
                aria-label="Add tag"
                placeholder="Add a tag, e.g. barbell"
                value={tagText}
                enterKeyHint="enter"
                onChange={(e) => {
                  const v = e.target.value
                  if (/[,;]/.test(v)) commitTags(v)
                  else setTagText(v)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitTags(tagText)
                  }
                }}
                onBlur={() => tagText.trim() && commitTags(tagText)}
              />
            </div>
            <Button variant="secondary" onClick={() => commitTags(tagText)} disabled={!tagText.trim()}>
              Add
            </Button>
          </div>
          {knownTags.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {knownTags.slice(0, 16).map((t) => (
                <Chip key={t} onClick={() => set('tags', addTags(draft.tags, [t]))} className="min-h-8 text-xs">
                  + {t}
                </Chip>
              ))}
            </div>
          )}
        </Section>

        <Section title="Media">
          <MediaEditor
            items={mediaItems}
            onAdd={onAddMedia}
            onMove={onMoveMedia}
            onDelete={setMediaToDelete}
            footnote={isNew ? 'Photos are resized and stored on this device when you save.' : 'Media changes are saved right away.'}
          />
          <Input
            label="Video link"
            type="url"
            inputMode="url"
            placeholder="https://youtube.com/watch?v=…"
            value={draft.videoUrl}
            onChange={(e) => set('videoUrl', e.target.value)}
            error={videoError}
            hint={video && youTubeEmbedUrl(video) ? 'YouTube video: plays inside the app.' : undefined}
          />
          {video && youTubeEmbedUrl(video) && <VideoLink url={video} title={draft.name || 'Exercise'} />}
        </Section>

        <Button type="submit" size="lg" block disabled={saving}>
          {isNew ? 'Create exercise' : 'Save changes'}
        </Button>
        {!isNew && (
          <Button variant="ghost" block onClick={() => setConfirmDelete(true)}>
            <span className="inline-flex items-center gap-2 text-danger">
              <Trash2 size={18} aria-hidden />
              Delete exercise
            </span>
          </Button>
        )}
      </form>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete "${existing?.name ?? 'exercise'}"?`}
        message="The exercise and its media are removed from the library. Logged history is kept; workouts that use it will show it as unknown."
        confirmLabel="Delete"
        danger
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
      <ConfirmDialog
        open={mediaToDelete != null}
        title={`Delete this ${mediaToDelete?.kind ?? 'item'}?`}
        confirmLabel="Delete"
        danger
        onConfirm={() => {
          const item = mediaToDelete
          setMediaToDelete(null)
          if (item) void removeMedia(item)
        }}
        onCancel={() => setMediaToDelete(null)}
      />
    </Page>
  )
}
