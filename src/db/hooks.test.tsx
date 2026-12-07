// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '@/test/db'
import { startSession, useActiveSession } from './actions'
import { createExercise, useExercise, useExercises } from './exercises'
import { useKv } from './kv'
import { finishSession } from './sessions'

beforeEach(resetDb)

describe('live-query hooks', () => {
  it('useExercises / useExercise update when the DB changes', async () => {
    const { result } = renderHook(() => useExercises())
    await waitFor(() => expect(result.current).toEqual([]))
    const ex = await act(() => createExercise({ name: 'Plank', mode: 'hold' }))
    await waitFor(() => expect(result.current?.map((e) => e.name)).toEqual(['Plank']))
    const single = renderHook(() => useExercise(ex.id))
    await waitFor(() => expect(single.result.current?.mode).toBe('hold'))
  })

  it('useActiveSession goes from null to the session and back', async () => {
    const { result } = renderHook(() => useActiveSession())
    await waitFor(() => expect(result.current).toBeNull())
    const id = await act(() => startSession())
    await waitFor(() => expect(result.current?.id).toBe(id))
    await act(() => finishSession(id))
    await waitFor(() => expect(result.current).toBeNull())
  })

  it('useKv returns the fallback until set', async () => {
    const { result } = renderHook(() => useKv('soundEnabled', true))
    expect(result.current).toBe(true)
  })
})
