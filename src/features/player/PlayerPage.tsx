// /play/:sessionId — full-screen player (SPEC §6). State machine in machine.ts.
import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { CheckCircle2, ListPlus, Menu, Pause, Play, Plus, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { getSession, setKv, updateSession, useExercisesById, useKv, useSetLogsForSession } from '@/db'
import { buildTimeline, estimateDurationSec, estimateStepSec, formatDuration, formatDurationHuman, type Block, type Step } from '@/domain'
import { Button, ConfirmDialog, EmptyState, IconButton, LinkButton, Page, Sheet, Switch } from '@/ui'
import { AddExercise } from './AddExercise'
import { audioReady, unlockAudio } from './audio'
import { ExerciseSheet } from './ExerciseSheet'
import { formatTarget } from './format'
import { stepElapsedMs, targetKey, totalElapsedMs } from './machine'
import { RestView } from './RestView'
import { usePlayerEngine } from './usePlayerEngine'
import { useWakeLock } from './useWakeLock'
import { WorkView } from './WorkView'

/** Sound preference: kv `sound` (player) and `soundEnabled` (typed key); off if either is false. */
function useSoundPref(): [boolean, (on: boolean) => void] {
  const a = useKv('sound', true)
  const b = useKv('soundEnabled', true)
  const on = a !== false && b !== false
  const set = (v: boolean) => {
    void setKv('sound', v)
    void setKv('soundEnabled', v)
  }
  return [on, set]
}

export default function PlayerPage() {
  const { sessionId = '' } = useParams()
  const navigate = useNavigate()
  const session = useLiveQuery(async () => (await getSession(sessionId)) ?? null, [sessionId])
  const exercisesById = useExercisesById()
  const logs = useSetLogsForSession(sessionId)
  const [soundOn, setSoundOn] = useSoundPref()

  const items = session?.items
  const timeline = useMemo(() => (items && exercisesById ? buildTimeline(items, exercisesById) : undefined), [items, exercisesById])
  const summaryPath = `/play/${sessionId}/summary`

  const engine = usePlayerEngine(session, timeline, {
    soundOn,
    // A planned workout goes straight to its summary at the end; an ad-hoc one
    // stays so the next exercise can be added.
    onFinished: () => {
      if (session?.workoutId) navigate(summaryPath, { replace: true })
    },
  })
  const { state, now, dispatch } = engine

  const [menuOpen, setMenuOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [infoFor, setInfoFor] = useState<string | null>(null)

  const playing = Boolean(state && timeline && state.stepIndex < timeline.length)
  useWakeLock(playing)

  // Any tap unlocks audio (needed again after a reload on iOS).
  useEffect(() => {
    if (!soundOn) return
    const onTap = () => unlockAudio()
    document.addEventListener('pointerdown', onTap)
    return () => document.removeEventListener('pointerdown', onTap)
  }, [soundOn])

  if (session === null) {
    return (
      <Page title="Player" back="/">
        <EmptyState title="Session not found" message="It may have been deleted." action={<LinkButton to="/">Home</LinkButton>} />
      </Page>
    )
  }
  if (session === undefined || !exercisesById || !timeline || !engine.ready) {
    return <div className="h-dvh bg-bg" aria-busy="true" />
  }
  if (session.status !== 'active') return <Navigate to={summaryPath} replace />

  const addBlock = async (block: Block) => {
    unlockAudio()
    const fresh = await getSession(session.id)
    const nextItems = [...(fresh?.items ?? session.items), block]
    await updateSession(session.id, { items: nextItems })
    const tl = buildTimeline(nextItems, exercisesById)
    if (!engine.state) engine.start(tl)
    else dispatch({ type: 'blockAppended', blockId: block.id }, tl)
  }
  const addSheet = <AddExercise open={adding} onClose={() => setAdding(false)} onAdd={(b) => void addBlock(b)} />

  const endWorkout = async () => {
    setConfirmEnd(false)
    setMenuOpen(false)
    dispatch({ type: 'end' })
    await engine.flush()
    navigate(summaryPath)
  }

  // --- Not started ---------------------------------------------------------
  if (!state) {
    if (timeline.length === 0) {
      return (
        <FullScreen>
          <TopBar title={session.workoutName} onClose={() => navigate('/')} />
          <main className="flex flex-1 flex-col items-center justify-center px-4">
            <EmptyState
              icon={<ListPlus size={48} />}
              title="No exercises yet"
              message="Add an exercise to start. You can keep adding as you go."
              action={
                <Button size="xl" icon={<Plus size={28} />} onClick={() => setAdding(true)}>
                  Add exercise
                </Button>
              }
            />
          </main>
          {addSheet}
        </FullScreen>
      )
    }
    const works = timeline.filter((s) => s.kind === 'work')
    return (
      <FullScreen>
        <TopBar title={session.workoutName} onClose={() => navigate('/')} />
        <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <h1 className="text-3xl font-bold">{session.workoutName}</h1>
          <p className="text-xl text-muted">
            {works.length} set{works.length === 1 ? '' : 's'} · about {formatDurationHuman(estimateDurationSec(session.items, exercisesById))}
          </p>
          <p className="text-lg">
            First: <span className="font-semibold">{works[0]?.label}</span>
            {works[0] ? ` · ${formatTarget(works[0].mode, works[0].planned)}` : ''}
          </p>
          <p className="max-w-sm text-sm text-muted">The screen stays on and beeps announce every change. Turn the volume up.</p>
        </main>
        <footer className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button size="xl" block icon={<Play size={30} />} onClick={() => engine.start()}>
            Start
          </Button>
        </footer>
      </FullScreen>
    )
  }

  const step: Step | undefined = timeline[state.stepIndex]

  // --- Past the last step --------------------------------------------------
  if (!step) {
    return (
      <FullScreen>
        <TopBar title={session.workoutName} onClose={() => navigate('/')} elapsed={totalElapsedMs(state, now)} progress={1} />
        <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center" data-testid="finished-view">
          <CheckCircle2 size={64} className="text-ok" />
          <h1 className="text-3xl font-bold">All sets done</h1>
          <p className="text-xl text-muted">Total {formatDuration(totalElapsedMs(state, now) / 1000)}</p>
        </main>
        <footer className="flex flex-col gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button size="xl" block onClick={() => navigate(summaryPath)}>
            See summary
          </Button>
          <Button variant="secondary" size="lg" block icon={<Plus size={22} />} onClick={() => setAdding(true)}>
            Add exercise
          </Button>
        </footer>
        {addSheet}
      </FullScreen>
    )
  }

  // --- Running ---------------------------------------------------------------
  const paused = state.pausedAtMs != null
  const estimates = timeline.map(estimateStepSec)
  const totalEst = estimates.reduce((a, b) => a + b, 0)
  const doneEst = estimates.slice(0, state.stepIndex).reduce((a, b) => a + b, 0) + Math.min(estimates[state.stepIndex], stepElapsedMs(state, now) / 1000)
  const workSteps = timeline.filter((s) => s.kind === 'work')
  const setsDone = workSteps.filter((s) => s.index < state.stepIndex).length
  const isRest = step.kind === 'rest'
  const next = timeline[state.stepIndex + 1]
  const justDone = isRest ? logs?.find((l) => l.order === step.index - 1) : undefined

  return (
    <FullScreen rest={isRest}>
      <TopBar
        title={`${session.workoutName} · ${setsDone}/${workSteps.length} sets`}
        onClose={() => navigate('/')}
        elapsed={totalElapsedMs(state, now)}
        progress={totalEst > 0 ? doneEst / totalEst : state.stepIndex / timeline.length}
        actions={
          <>
            <IconButton icon={soundOn ? <Volume2 size={24} /> : <VolumeX size={24} />} label={soundOn ? 'Mute sound' : 'Turn sound on'} onClick={() => setSoundOn(!soundOn)} />
            <IconButton icon={<Menu size={24} />} label="Workout menu" onClick={() => setMenuOpen(true)} />
          </>
        }
      />
      {soundOn && !audioReady() && (
        <button type="button" onClick={unlockAudio} className="bg-warn/15 px-4 py-2 text-center text-sm font-semibold text-warn">
          Tap anywhere to enable sound
        </button>
      )}
      {paused && (
        <div className="bg-warn px-4 py-2 text-center text-xl font-bold uppercase tracking-widest text-black" role="status">
          Paused
        </div>
      )}

      <main className="min-h-0 flex-1 overflow-y-auto">
        {isRest ? (
          <RestView
            step={step}
            next={next}
            state={state}
            now={now}
            log={justDone}
            exercisesById={exercisesById}
            onAdjustRest={(deltaSec) => dispatch({ type: 'adjustRest', deltaSec })}
            onAdjustNext={(values) => next && dispatch({ type: 'setTarget', key: targetKey(next), values })}
          />
        ) : (
          <WorkView
            step={step}
            state={state}
            now={now}
            exercise={exercisesById[step.exerciseId]}
            sessionId={session.id}
            onOpenExercise={() => setInfoFor(step.exerciseId)}
            onAdjust={(values) => dispatch({ type: 'setTarget', key: targetKey(step), values })}
          />
        )}
      </main>

      <footer className="flex flex-col gap-3 border-t border-line bg-bg/95 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {!isRest && !step.auto && (
          <Button size="xl" block onClick={() => dispatch({ type: 'done' })} className="min-h-24 text-4xl">
            Done
          </Button>
        )}
        <div className="grid grid-cols-3 gap-3">
          <Button variant="secondary" size="lg" icon={<SkipBack size={22} />} onClick={() => dispatch({ type: 'previous' })} aria-label="Previous set">
            Prev
          </Button>
          <Button
            variant={paused ? 'primary' : 'secondary'}
            size="lg"
            icon={paused ? <Play size={22} /> : <Pause size={22} />}
            onClick={() => dispatch({ type: paused ? 'resume' : 'pause' })}
          >
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            variant={isRest ? 'primary' : 'secondary'}
            size="lg"
            icon={<SkipForward size={22} />}
            onClick={() => dispatch({ type: 'skip' })}
            aria-label={isRest ? 'Skip rest' : 'Skip set'}
          >
            Skip
          </Button>
        </div>
      </footer>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Workout">
        <div className="flex flex-col gap-3">
          <Button
            variant="secondary"
            size="lg"
            block
            onClick={() => {
              setMenuOpen(false)
              dispatch({ type: 'skipBlock' })
            }}
          >
            Skip block
          </Button>
          <Button
            variant="secondary"
            size="lg"
            block
            icon={<Plus size={22} />}
            onClick={() => {
              setMenuOpen(false)
              setAdding(true)
            }}
          >
            Add exercise
          </Button>
          <Switch label="Sound" checked={soundOn} onChange={setSoundOn} />
          <Button variant="danger" size="lg" block onClick={() => setConfirmEnd(true)}>
            End workout
          </Button>
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirmEnd}
        title="End workout?"
        message="Sets not done yet are not logged. You can still edit results on the summary."
        confirmLabel="End workout"
        danger
        onConfirm={() => void endWorkout()}
        onCancel={() => setConfirmEnd(false)}
      />
      {addSheet}
      <ExerciseSheet exerciseId={infoFor ?? ''} open={infoFor !== null} onClose={() => setInfoFor(null)} />
    </FullScreen>
  )
}

function FullScreen({ children, rest }: { children: ReactNode; rest?: boolean }) {
  return <div className={clsx('flex h-dvh flex-col overflow-hidden', rest ? 'bg-[#071923]' : 'bg-bg')}>{children}</div>
}

function TopBar({ title, onClose, elapsed, progress, actions }: { title: string; onClose: () => void; elapsed?: number; progress?: number; actions?: ReactNode }) {
  return (
    <header className="shrink-0 pt-[env(safe-area-inset-top)]">
      <div className="flex min-h-14 items-center gap-1 px-2">
        <IconButton icon={<X size={24} />} label="Close player" onClick={onClose} />
        <div className="min-w-0 flex-1 text-center">
          {elapsed !== undefined && (
            <div className="text-2xl font-bold tabular-nums" aria-label="Total elapsed" data-testid="total-elapsed">
              {formatDuration(elapsed / 1000)}
            </div>
          )}
          <div className={clsx('truncate', elapsed !== undefined ? 'text-xs text-muted' : 'font-semibold')}>{title}</div>
        </div>
        {actions ?? <div className="size-11" />}
      </div>
      {progress !== undefined && (
        <div className="h-1.5 bg-surface-2" role="progressbar" aria-label="Workout progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <div className="h-full bg-accent" style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%` }} />
        </div>
      )}
    </header>
  )
}
