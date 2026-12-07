// Editor state for one workout: a local draft loaded once from Dexie, saved
// back (debounced) on every change. Saves are serialized and always write the
// latest draft; pending changes are flushed on unmount / page hide.
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getWorkout, saveWorkout } from '@/db'
import type { Workout } from '@/domain'

export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error'

export const AUTOSAVE_DELAY_MS = 400

export function useWorkoutDraft(id: string | undefined) {
  // null = not found, undefined = loading
  const stored = useLiveQuery(async () => (id && id !== 'new' ? ((await getWorkout(id)) ?? null) : null), [id])
  const [draft, setDraft] = useState<Workout | null>(null)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const latest = useRef<Workout | null>(null)
  const dirty = useRef(false)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Load once per workout id; later DB updates (our own saves) are ignored.
  useEffect(() => {
    if (stored && latest.current?.id !== stored.id) {
      if (dirty.current) void flush() // pending edits of the previous workout
      latest.current = stored
      dirty.current = false
      setDraft(stored)
      setStatus('saved')
    }
  }, [stored]) // eslint-disable-line react-hooks/exhaustive-deps -- flush is stable

  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (!dirty.current) return chain.current
    dirty.current = false
    setStatus('saving')
    const snapshot = latest.current // saves are serialized, so later flushes write later snapshots
    chain.current = chain.current
      .then(async () => {
        if (snapshot) await saveWorkout(snapshot)
        setStatus(dirty.current ? 'pending' : 'saved')
      })
      .catch((err) => {
        console.error('Autosave failed', err)
        dirty.current = true
        setStatus('error')
      })
    return chain.current
  }, [])

  const update = useCallback(
    (fn: (w: Workout) => Workout) => {
      const current = latest.current
      if (!current) return
      const next = fn(current)
      if (next === current) return
      latest.current = next
      dirty.current = true
      setDraft(next)
      setStatus('pending')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS)
    },
    [flush],
  )

  // Flush when leaving the page, hiding the tab, or switching workout.
  useEffect(() => {
    const onHide = () => void flush()
    const onVisibility = () => document.visibilityState === 'hidden' && onHide()
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVisibility)
      void flush()
    }
  }, [flush, draft?.id])

  return { draft: draft && draft.id === id ? draft : null, notFound: stored === null && id !== 'new', status, update, flush }
}
