// /workouts — list with estimated duration + block summary; create, duplicate, delete, start.
import { Clock, Copy, Dumbbell, Play, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { deleteWorkout, duplicateWorkout, startSession, useExercisesById, useWorkouts } from '@/db'
import { estimateDurationSec, formatDurationHuman, type Workout } from '@/domain'
import { Button, ConfirmDialog, EmptyState, IconButton, LinkButton, Page } from '@/ui'
import { workoutSummary } from './editorModel'

export default function WorkoutsPage() {
  const workouts = useWorkouts()
  const exercises = useExercisesById() ?? {}
  const navigate = useNavigate()
  const [toDelete, setToDelete] = useState<Workout | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const start = async (w: Workout) => {
    setBusy(w.id)
    try {
      const sessionId = await startSession({ workoutId: w.id })
      navigate(`/play/${sessionId}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page
      title="Workouts"
      wide
      actions={
        <LinkButton to="/workouts/new" icon={<Plus size={18} />}>
          New
        </LinkButton>
      }
    >
      {workouts && workouts.length === 0 ? (
        <EmptyState
          icon={<Dumbbell size={40} />}
          title="No workouts yet"
          message="Design a workout here, then start it at the gym."
          action={<LinkButton to="/workouts/new">Create a workout</LinkButton>}
        />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {(workouts ?? []).map((w) => {
            const blocks = w.items.length
            return (
              <li key={w.id} data-testid="workout-card" className="flex flex-col rounded-2xl border border-line bg-surface">
                <Link to={`/workouts/${w.id}`} className="flex flex-1 flex-col gap-1 rounded-t-2xl p-4 hover:bg-surface-2/50">
                  <span className="text-lg font-semibold">{w.name || 'Untitled workout'}</span>
                  <span className="flex items-center gap-1.5 text-sm font-medium text-accent" data-testid="workout-estimate">
                    <Clock size={16} />≈ {formatDurationHuman(estimateDurationSec(w.items, exercises))}
                  </span>
                  <span className="text-sm text-muted">{workoutSummary(w.items, exercises)}</span>
                  {w.note && <span className="line-clamp-2 text-sm text-muted">{w.note}</span>}
                </Link>
                <div className="flex items-center gap-1 border-t border-line p-2">
                  <Button icon={<Play size={18} />} onClick={() => start(w)} disabled={busy !== null || blocks === 0} aria-label={`Start ${w.name}`}>
                    Start
                  </Button>
                  <span className="flex-1" />
                  <IconButton icon={<Copy size={20} />} label={`Duplicate ${w.name}`} onClick={() => void duplicateWorkout(w.id)} />
                  <IconButton icon={<Trash2 size={20} />} label={`Delete ${w.name}`} variant="danger" onClick={() => setToDelete(w)} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        title="Delete workout?"
        message={toDelete && `“${toDelete.name}” will be deleted. Past sessions keep their own copy.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete) void deleteWorkout(toDelete.id)
          setToDelete(null)
        }}
      />
    </Page>
  )
}
