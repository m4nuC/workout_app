// Player state machine (pure). SPEC §6.
//
//   reduce(state, event, timeline, nowMs) → { state, effects }
//
// Timers are derived from wall-clock timestamps stored in the state, never from
// counters, so the state survives phone lock / background tab / reload. Every
// event first "catches up": auto steps whose deadline passed while nobody was
// looking are completed at their exact deadline (effects carry those times).
//
// Time model for the current step:
//   elapsedMs = (pausedAtMs ?? now) - stepStartedAtMs - stepPausedMs
//   plannedMs = (durationSec + stepAdjustSec [rest only]) * 1000
//   deadline  = stepStartedAtMs + stepPausedMs + plannedMs   (auto steps end there)
//
// stepIndex === timeline.length means "past the last step" (finishedAtMs set).
import type { PlayerState, SetValues, Step } from '@/domain'

export type PlayerEvent =
  | { type: 'tick' }
  | { type: 'done' } // work: set done; rest: end the rest now
  | { type: 'skip' } // work: skip the set (logged skipped); rest: end the rest now
  | { type: 'previous' } // back to the previous set (from a rest: redo the set just done)
  | { type: 'skipBlock' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'adjustRest'; deltaSec: number }
  | { type: 'setTarget'; key: string; values: SetValues }
  | { type: 'end' } // end the workout now
  | { type: 'blockAppended'; blockId: string } // the timeline already contains the new block

export type PlayerEffect =
  | {
      type: 'logWork'
      stepIndex: number
      startedAtMs: number
      endedAtMs: number
      workSec: number
      skipped: boolean
      planned: SetValues
      actual: SetValues
      onlyIfMissing?: boolean // bulk skips (skip block): never overwrite a set already logged
    }
  | { type: 'logRest'; stepIndex: number; workStepIndex: number; restSec: number; endedAtMs: number }
  | { type: 'cue'; cue: 'work' | 'rest' | 'end'; atMs: number }
  | { type: 'finished'; atMs: number }

export interface Result {
  state: PlayerState
  effects: PlayerEffect[]
}

/** Fresh state at the Start tap. */
export function startPlayer(nowMs: number, stepIndex = 0): PlayerState {
  return {
    stepIndex,
    stepStartedAtMs: nowMs,
    pausedAtMs: null,
    pausedTotalMs: 0,
    stepAdjustSec: 0,
    startedAtMs: nowMs,
    stepPausedMs: 0,
    finishedAtMs: null,
    targets: {},
  }
}

export const targetKey = (step: Pick<Step, 'blockId' | 'setId' | 'round'>) => `${step.blockId}:${step.setId}:${step.round}`

export function isFinished(state: PlayerState, timeline: Step[]): boolean {
  return state.stepIndex >= timeline.length
}

export function currentStep(state: PlayerState, timeline: Step[]): Step | undefined {
  return timeline[state.stepIndex]
}

/** Time spent in the current step, pauses excluded. */
export function stepElapsedMs(state: PlayerState, nowMs: number): number {
  const at = state.pausedAtMs ?? nowMs
  return Math.max(0, at - state.stepStartedAtMs - (state.stepPausedMs ?? 0))
}

/** Planned length of a step incl. ±15 s adjustments (rest), or null when open-ended (stopwatch). */
export function stepPlannedMs(state: PlayerState, step: Step): number | null {
  if (step.kind === 'rest') return Math.max(0, ((step.durationSec ?? 0) + state.stepAdjustSec) * 1000)
  if (step.auto) return (step.durationSec ?? 0) * 1000
  return null
}

/** Seconds left on the current step's countdown (negative = overrun), or null for a stopwatch step. */
export function stepRemainingSec(state: PlayerState, step: Step, nowMs: number): number | null {
  const planned = stepPlannedMs(state, step)
  if (planned === null) return null
  return (planned - stepElapsedMs(state, nowMs)) / 1000
}

/** Total workout time since Start, pauses excluded. */
export function totalElapsedMs(state: PlayerState, nowMs: number): number {
  const start = state.startedAtMs ?? state.stepStartedAtMs
  // While paused the clock stops at pausedAtMs (the current pause is not in pausedTotalMs yet).
  const end = state.finishedAtMs ?? state.pausedAtMs ?? nowMs
  return Math.max(0, end - start - state.pausedTotalMs)
}

/** Planned values with live adjustments applied (what the user is about to do). */
export function effectiveTarget(state: PlayerState, step: Step): SetValues {
  return { ...step.planned, ...(state.targets?.[targetKey(step)] ?? {}) }
}

/** Prefilled result of a finished work step. */
export function actualFor(state: PlayerState, step: Step, workSec: number, skipped: boolean): SetValues {
  if (skipped) return {}
  const a: SetValues = effectiveTarget(state, step)
  const sec = Math.round(workSec)
  switch (step.mode) {
    case 'duration':
      a.durationSec = sec
      break
    case 'hold':
      a.durationSec = sec
      a.completed = step.durationSec ? sec >= step.durationSec : true
      break
    case 'distance':
      a.durationSec = sec // time to cover the distance (stopwatch)
      break
    case 'climb':
      a.sent = true
      break
    default:
      break
  }
  return a
}

// ---------------------------------------------------------------------------

/** Complete auto steps whose deadline is ≤ now. Returns the same state object when nothing happened. */
export function catchUp(state: PlayerState, timeline: Step[], nowMs: number): Result {
  const effects: PlayerEffect[] = []
  let s = state
  // Bounded by the timeline length (each iteration moves forward one step).
  while (s.pausedAtMs == null && s.stepIndex < timeline.length) {
    const step = timeline[s.stepIndex]
    if (!step.auto) break
    const planned = stepPlannedMs(s, step) ?? 0
    const deadline = s.stepStartedAtMs + (s.stepPausedMs ?? 0) + planned
    if (deadline > nowMs) break
    s = completeCurrent(s, timeline, deadline, false, effects)
  }
  return { state: s, effects }
}

export function reduce(state: PlayerState, event: PlayerEvent, timeline: Step[], nowMs: number): Result {
  if (event.type === 'resume') {
    if (state.pausedAtMs == null) return catchUp(state, timeline, nowMs)
    return catchUp(resumeAt(state, nowMs), timeline, nowMs)
  }

  // Everything else starts from an up-to-date state.
  const caught = catchUp(state, timeline, nowMs)
  let s = caught.state
  const effects = [...caught.effects]
  const done = (): Result => ({ state: s, effects })
  const step = currentStep(s, timeline)

  switch (event.type) {
    case 'tick':
      return caught

    case 'pause':
      if (s.pausedAtMs != null || !step) return done()
      s = { ...s, pausedAtMs: nowMs }
      return done()

    case 'setTarget': {
      const prev = s.targets?.[event.key] ?? {}
      s = { ...s, targets: { ...(s.targets ?? {}), [event.key]: { ...prev, ...event.values } } }
      return done()
    }

    case 'adjustRest': {
      if (!step || step.kind !== 'rest') return done()
      const base = step.durationSec ?? 0
      let adjust = Math.max(-base, s.stepAdjustSec + event.deltaSec)
      if (step.auto) {
        // An auto rest cannot end in the past: at most it ends now.
        const elapsedSec = stepElapsedMs(s, nowMs) / 1000
        adjust = Math.max(adjust, elapsedSec - base)
      }
      s = { ...s, stepAdjustSec: adjust }
      const after = catchUp(s, timeline, nowMs)
      s = after.state
      effects.push(...after.effects)
      return done()
    }

    case 'done':
    case 'skip': {
      if (!step) return done()
      s = resumeAt(s, nowMs)
      const skipped = event.type === 'skip' && step.kind === 'work'
      s = completeCurrent(s, timeline, nowMs, skipped, effects)
      return done()
    }

    case 'previous': {
      s = resumeAt(s, nowMs)
      let target: number
      if (!step) {
        target = lastIndex(timeline, (t) => t.kind === 'work', timeline.length - 1)
      } else if (step.kind === 'rest') {
        target = s.stepIndex - 1
      } else {
        target = lastIndex(timeline, (t) => t.kind === 'work', s.stepIndex - 1)
        if (target < 0) target = s.stepIndex
      }
      if (target < 0) return done()
      s = enterStep(s, target, nowMs)
      effects.push(cueFor(timeline, target, nowMs))
      return done()
    }

    case 'skipBlock': {
      if (!step) return done()
      s = resumeAt(s, nowMs)
      // A rest after a block belongs to the block coming next.
      const ref = step.kind === 'rest' && step.restKind !== 'betweenSets' ? (timeline[s.stepIndex + 1] ?? step) : step
      const sameBlock = (t: Step) => t.blockId === ref.blockId && t.round === ref.round
      let next = s.stepIndex + 1
      while (next < timeline.length && (sameBlock(timeline[next]) || timeline[next].kind === 'rest')) next++
      // Current step: log what happened so far.
      if (step.kind === 'rest') pushRestLog(s, step, nowMs, effects)
      else pushWorkLog(s, step, nowMs, true, effects)
      for (let i = s.stepIndex + 1; i < next; i++) {
        const t = timeline[i]
        if (t.kind === 'work') {
          effects.push({ type: 'logWork', stepIndex: i, startedAtMs: nowMs, endedAtMs: nowMs, workSec: 0, skipped: true, planned: t.planned, actual: {}, onlyIfMissing: true })
        }
      }
      if (next >= timeline.length) {
        s = finishAt(s, timeline.length, nowMs)
        effects.push({ type: 'cue', cue: 'end', atMs: nowMs }, { type: 'finished', atMs: nowMs })
      } else {
        s = enterStep(s, next, nowMs)
        effects.push(cueFor(timeline, next, nowMs))
      }
      return done()
    }

    case 'end': {
      if (s.finishedAtMs != null && !step) return done()
      if (step) {
        const endMs = s.pausedAtMs ?? nowMs
        if (step.kind === 'rest') pushRestLog(s, step, endMs, effects)
        else if (step.auto && stepElapsedMs(s, nowMs) >= 1000) pushWorkLog(s, step, endMs, false, effects)
      }
      s = resumeAt(s, nowMs)
      s = finishAt(s, timeline.length, nowMs)
      effects.push({ type: 'finished', atMs: nowMs })
      return done()
    }

    case 'blockAppended': {
      // Only matters when we were past the end (ad-hoc session): jump to the new block.
      if (s.stepIndex < timeline.length && s.finishedAtMs == null) return done()
      const first = timeline.findIndex((t) => t.blockId === event.blockId && t.kind === 'work')
      if (first < 0) return done()
      s = { ...enterStep(resumeAt(s, nowMs), first, nowMs), finishedAtMs: null }
      effects.push(cueFor(timeline, first, nowMs))
      return done()
    }
  }
}

// --- helpers ---------------------------------------------------------------

function resumeAt(s: PlayerState, nowMs: number): PlayerState {
  if (s.pausedAtMs == null) return s
  const paused = Math.max(0, nowMs - s.pausedAtMs)
  return { ...s, pausedAtMs: null, pausedTotalMs: s.pausedTotalMs + paused, stepPausedMs: (s.stepPausedMs ?? 0) + paused }
}

function enterStep(s: PlayerState, index: number, atMs: number): PlayerState {
  return { ...s, stepIndex: index, stepStartedAtMs: atMs, stepPausedMs: 0, stepAdjustSec: 0, finishedAtMs: null }
}

function finishAt(s: PlayerState, length: number, atMs: number): PlayerState {
  return { ...s, stepIndex: length, stepStartedAtMs: atMs, stepPausedMs: 0, stepAdjustSec: 0, pausedAtMs: null, finishedAtMs: atMs }
}

function cueFor(timeline: Step[], index: number, atMs: number): PlayerEffect {
  return { type: 'cue', cue: timeline[index]?.kind === 'rest' ? 'rest' : 'work', atMs }
}

function workSecAt(s: PlayerState, endMs: number): number {
  return Math.max(0, (endMs - s.stepStartedAtMs - (s.stepPausedMs ?? 0)) / 1000)
}

function pushWorkLog(s: PlayerState, step: Step, endMs: number, skipped: boolean, effects: PlayerEffect[]) {
  const workSec = round1(workSecAt(s, endMs))
  effects.push({
    type: 'logWork',
    stepIndex: step.index,
    startedAtMs: s.stepStartedAtMs,
    endedAtMs: endMs,
    workSec,
    skipped,
    planned: step.planned,
    actual: actualFor(s, step, workSec, skipped),
  })
}

function pushRestLog(s: PlayerState, step: Step, endMs: number, effects: PlayerEffect[]) {
  effects.push({ type: 'logRest', stepIndex: step.index, workStepIndex: step.index - 1, restSec: round1(workSecAt(s, endMs)), endedAtMs: endMs })
}

/** End the current step at `endMs` and enter the next one (or finish). */
function completeCurrent(s: PlayerState, timeline: Step[], endMs: number, skipped: boolean, effects: PlayerEffect[]): PlayerState {
  const step = timeline[s.stepIndex]
  if (step.kind === 'work') pushWorkLog(s, step, endMs, skipped, effects)
  else pushRestLog(s, step, endMs, effects)
  const next = s.stepIndex + 1
  if (next >= timeline.length) {
    effects.push({ type: 'cue', cue: 'end', atMs: endMs }, { type: 'finished', atMs: endMs })
    return finishAt(s, timeline.length, endMs)
  }
  effects.push(cueFor(timeline, next, endMs))
  return enterStep(s, next, endMs)
}

function lastIndex(timeline: Step[], pred: (t: Step) => boolean, from: number): number {
  for (let i = Math.min(from, timeline.length - 1); i >= 0; i--) if (pred(timeline[i])) return i
  return -1
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}
