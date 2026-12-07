// Glue between the pure machine and the browser: wall clock, 4 Hz tick,
// catch-up on visibility change, beeps, persistence queue.
import { useCallback, useEffect, useRef, useState } from 'react'
import { updateSession } from '@/db'
import type { PlayerState, Session, Step } from '@/domain'
import { playCue, unlockAudio, type Cue } from './audio'
import { reduce, startPlayer, stepRemainingSec, type PlayerEvent, type Result } from './machine'
import { persistPlayer } from './persist'

const TICK_MS = 250
/** Cues older than this (catch-up after the phone was locked) stay silent. */
const CUE_FRESH_MS = 2000

const CUE_SOUND: Record<'work' | 'rest' | 'end', Cue> = { work: 'go', rest: 'rest', end: 'end' }

export interface PlayerEngine {
  ready: boolean // initial state loaded from the session
  state: PlayerState | null // null = not started yet
  now: number // re-rendered at 4 Hz while running
  dispatch: (event: PlayerEvent, timeline?: Step[]) => Result | null
  start: (timeline?: Step[]) => void
  flush: () => Promise<void> // resolves once every pending write is stored
}

export function usePlayerEngine(
  session: Session | null | undefined,
  timeline: Step[] | undefined,
  options: { soundOn: boolean; onFinished?: () => void },
): PlayerEngine {
  const [state, setState] = useState<PlayerState | null>(null)
  const [ready, setReady] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const stateRef = useRef<PlayerState | null>(null)
  const timelineRef = useRef<Step[]>([])
  const sessionIdRef = useRef<string | null>(null)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const soundRef = useRef(options.soundOn)
  const onFinishedRef = useRef(options.onFinished)
  const lastBeep = useRef('')

  if (timeline) timelineRef.current = timeline
  soundRef.current = options.soundOn
  onFinishedRef.current = options.onFinished
  if (session) sessionIdRef.current = session.id

  const enqueue = useCallback((job: () => Promise<void>) => {
    queue.current = queue.current.then(job).catch((err) => console.error('Player: saving failed', err))
  }, [])

  const commit = useCallback(
    (r: Result, tl: Step[]) => {
      stateRef.current = r.state
      setState(r.state)
      const t = Date.now()
      if (soundRef.current) {
        const cue = [...r.effects].reverse().find((e) => e.type === 'cue' && t - e.atMs < CUE_FRESH_MS)
        if (cue && cue.type === 'cue') playCue(CUE_SOUND[cue.cue])
      }
      const id = sessionIdRef.current
      if (id) enqueue(() => persistPlayer(id, r.state, r.effects, tl))
      if (r.effects.some((e) => e.type === 'finished')) {
        const cb = onFinishedRef.current
        if (cb) void queue.current.then(cb)
      }
    },
    [enqueue],
  )

  const dispatch = useCallback(
    (event: PlayerEvent, tlOverride?: Step[]): Result | null => {
      const s = stateRef.current
      if (!s) return null
      const tl = tlOverride ?? timelineRef.current
      if (tlOverride) timelineRef.current = tlOverride
      const r = reduce(s, event, tl, Date.now())
      if (r.state !== s || r.effects.length > 0) commit(r, tl)
      setNow(Date.now())
      return r
    },
    [commit],
  )

  const start = useCallback(
    (tlOverride?: Step[]) => {
      unlockAudio()
      const tl = tlOverride ?? timelineRef.current
      if (tlOverride) timelineRef.current = tlOverride
      const t = Date.now()
      const s = startPlayer(t)
      const id = sessionIdRef.current
      if (id) enqueue(() => updateSession(id, { startedAt: new Date(t).toISOString() }))
      commit({ state: s, effects: tl.length ? [{ type: 'cue', cue: tl[0].kind === 'rest' ? 'rest' : 'work', atMs: t }] : [] }, tl)
      setNow(t)
    },
    [commit, enqueue],
  )

  // Load the persisted state once, then catch up immediately.
  useEffect(() => {
    if (ready || !session || !timeline) return
    if (session.player) {
      stateRef.current = session.player
      setState(session.player)
      dispatch({ type: 'tick' })
    }
    setReady(true)
  }, [ready, session, timeline, dispatch])

  // 3-2-1 before every countdown end, and a "go" tone when a manual rest reaches zero.
  const countdownBeeps = useCallback(() => {
    const s = stateRef.current
    if (!s || s.pausedAtMs != null || !soundRef.current) return
    const step = timelineRef.current[s.stepIndex]
    if (!step) return
    const rem = stepRemainingSec(s, step, Date.now())
    if (rem === null) return
    const base = `${s.stepIndex}:${s.stepStartedAtMs}`
    let key = ''
    let cue: Cue | null = null
    if (rem > 0 && rem <= 3) {
      key = `${base}:${Math.ceil(rem)}`
      cue = 'tick'
    } else if (rem <= 0 && rem > -1 && step.kind === 'rest' && !step.auto) {
      key = `${base}:zero`
      cue = 'go'
    }
    if (cue && lastBeep.current !== key) {
      lastBeep.current = key
      playCue(cue)
    }
  }, [])

  const running = state !== null
  useEffect(() => {
    if (!running) return
    const tick = () => {
      dispatch({ type: 'tick' })
      countdownBeeps()
    }
    const id = window.setInterval(tick, TICK_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [running, dispatch, countdownBeeps])

  const flush = useCallback(() => queue.current, [])

  return { ready, state, now, dispatch, start, flush }
}
