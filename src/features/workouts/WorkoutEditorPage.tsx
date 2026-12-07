// /workouts/:workoutId — workout editor with autosave (`new` creates one). SPEC §3, §4.
import clsx from 'clsx'
import { Clock, Play, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { createWorkout, startSession, updateExercise, useExercisesById } from '@/db'
import { allBlocks, estimateDurationSec, formatDurationHuman, type Exercise, type WorkoutItem } from '@/domain'
import { Button, EmptyState, ExercisePicker, Input, LinkButton, Page, TextArea } from '@/ui'
import { addBlock, findItem, newBlockFor, refreshProgressions } from './editorModel'
import { EditorContext, type EditorApi } from './editorContext'
import { useMediaQuery } from './fields'
import { BlockEditor, GroupEditor } from './ItemEditors'
import { ItemList } from './ItemList'
import { useWorkoutDraft, type SaveStatus } from './useWorkoutDraft'

const STATUS_TEXT: Record<SaveStatus, string> = { saved: 'Saved', pending: 'Saving…', saving: 'Saving…', error: 'Not saved' }

export default function WorkoutEditorPage() {
  const { workoutId } = useParams()
  if (workoutId === 'new') return <CreateWorkout />
  return <Editor key={workoutId} workoutId={workoutId!} />
}

/** /workouts/new: create a workout, then edit it (replace the URL). */
function CreateWorkout() {
  const navigate = useNavigate()
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return // StrictMode runs effects twice
    started.current = true
    createWorkout({ name: 'New workout' }).then((w) => navigate(`/workouts/${w.id}`, { replace: true, state: { isNew: true } }))
  }, [navigate])
  return <Page title="New workout" back="/workouts" />
}

function Editor({ workoutId }: { workoutId: string }) {
  const navigate = useNavigate()
  const isNew = Boolean((useLocation().state as { isNew?: boolean } | null)?.isNew)
  const exercisesById = useExercisesById()
  const exercises = useMemo(() => exercisesById ?? {}, [exercisesById])
  const { draft, notFound, status, update, flush } = useWorkoutDraft(workoutId)
  const desktop = useMediaQuery('(min-width: 1024px)')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [starting, setStarting] = useState(false)

  const items = draft?.items ?? []
  const setItems = (fn: (items: WorkoutItem[]) => WorkoutItem[]) => update((w) => {
    const next = fn(w.items)
    return next === w.items ? w : { ...w, items: next }
  })

  // Keep computed weights in line with the exercises' current max / increment.
  useEffect(() => {
    if (exercisesById && draft) setItems((it) => refreshProgressions(it, exercisesById))
  }, [exercisesById, draft?.items]) // eslint-disable-line react-hooks/exhaustive-deps

  // Desktop: always show something in the side panel.
  useEffect(() => {
    if (desktop && draft && !findItem(draft.items, selectedId) && draft.items.length > 0) setSelectedId(draft.items[0].id)
  }, [desktop, draft, selectedId])

  if (notFound)
    return (
      <Page title="Workout" back="/workouts">
        <EmptyState title="Workout not found" message="It may have been deleted." action={<LinkButton to="/workouts">Back to workouts</LinkButton>} />
      </Page>
    )
  if (!draft) return <Page title="Workout" back="/workouts" />

  const estimate = estimateDurationSec(items, exercises)
  const blockCount = allBlocks(items).length
  const selected = findItem(items, selectedId)
  const selectedInGroup = selected?.kind === 'block' && !items.some((i) => i.id === selected.id)

  const api: EditorApi = {
    items,
    exercises,
    setItems,
    selectedId,
    select: setSelectedId,
    desktop,
    setMax: (exerciseId, kg) => void updateExercise(exerciseId, { maxWeightKg: kg }),
  }

  const onPick = (exercise: Exercise) => {
    const block = newBlockFor(exercise)
    setItems((it) => addBlock(it, block))
    setSelectedId(block.id)
    requestAnimationFrame(() => document.getElementById(`item-${block.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const start = async () => {
    setStarting(true)
    try {
      await flush()
      const sessionId = await startSession({ workoutId })
      navigate(`/play/${sessionId}`)
    } finally {
      setStarting(false)
    }
  }

  return (
    <EditorContext.Provider value={api}>
      <Page
        wide
        back="/workouts"
        title={draft.name || 'Untitled workout'}
        subtitle={
          <span data-testid="save-status" data-status={status} className={clsx(status === 'error' && 'text-danger')}>
            {STATUS_TEXT[status]}
          </span>
        }
        actions={
          <Button icon={<Play size={18} />} onClick={start} disabled={starting || blockCount === 0}>
            Start
          </Button>
        }
      >
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-start lg:gap-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <Input
                label="Name"
                value={draft.name}
                autoFocus={isNew}
                onFocus={(e) => isNew && e.currentTarget.select()}
                onChange={(e) => update((w) => ({ ...w, name: e.target.value }))}
                className="text-lg font-semibold"
              />
              <TextArea label="Note" rows={2} placeholder="Goal, warm-up, equipment…" value={draft.note} onChange={(e) => update((w) => ({ ...w, note: e.target.value }))} />
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
              <Clock size={22} className="shrink-0 text-accent" />
              <div className="min-w-0">
                <p className="text-lg font-bold" data-testid="estimate">
                  ≈ {formatDurationHuman(estimate)}
                </p>
                <p className="text-sm text-muted">
                  Estimated · {blockCount} block{blockCount === 1 ? '' : 's'}
                </p>
              </div>
            </div>

            {items.length === 0 ? (
              <EmptyState title="No exercises yet" message="Add a first block: pick an exercise, then set its sets and rests." />
            ) : (
              <ItemList />
            )}

            <Button variant="secondary" size="lg" block icon={<Plus size={20} />} onClick={() => setPicking(true)}>
              Add exercise
            </Button>
            <p className="text-sm text-muted">Drag the grip to reorder (or use the arrows). Use “Group with next” to make a superset or circuit.</p>
          </div>

          {desktop && (
            <aside className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-4" aria-label="Selected item">
              {selected ? (
                <>
                  <h2 className="mb-3 text-lg font-bold">
                    {selected.kind === 'group' ? selected.name || 'Group' : (exercises[selected.exerciseId]?.name ?? 'Unknown exercise')}
                    {selected.kind === 'block' && selected.note && <span className="font-normal text-muted"> · {selected.note}</span>}
                  </h2>
                  {selected.kind === 'group' ? (
                    <GroupEditor group={selected} />
                  ) : (
                    <BlockEditor key={selected.id} block={selected} inGroup={selectedInGroup} />
                  )}
                </>
              ) : (
                <p className="text-muted">Select a block to edit it.</p>
              )}
            </aside>
          )}
        </div>
        <ExercisePicker open={picking} onClose={() => setPicking(false)} onPick={onPick} title="Add exercise" />
      </Page>
    </EditorContext.Provider>
  )
}
