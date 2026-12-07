import { describe, expect, it } from 'vitest'
import { seedExercises, seedFirstWorkout, SEED_IDS } from '@/domain/seed'
import { makeLog } from '@/test/factories'
import {
  actualFields,
  applyActualChanges,
  formatSetValues,
  groupLogsByExercise,
  sessionCategories,
  sessionDurationSec,
  workRestTotals,
} from './historyLogic'

describe('history logic', () => {
  it('groups logs by exercise in order of first appearance', () => {
    const logs = [
      makeLog({ id: 'c', exerciseId: 'b', order: 3 }),
      makeLog({ id: 'a', exerciseId: 'a', order: 1 }),
      makeLog({ id: 'b', exerciseId: 'b', order: 2 }),
      makeLog({ id: 'd', exerciseId: 'a', order: 4 }),
      makeLog({ id: 'x', exerciseId: 'a', order: 5, deletedAt: '2026-12-01T00:00:00Z' }),
    ]
    expect(groupLogsByExercise(logs).map((g) => [g.exerciseId, g.logs.map((l) => l.id)])).toEqual([
      ['a', ['a', 'd']],
      ['b', ['b', 'c']],
    ])
  })

  it('computes duration and work/rest totals', () => {
    expect(sessionDurationSec({ startedAt: '2026-12-07T10:00:00.000Z', endedAt: '2026-12-07T11:40:00.000Z' })).toBe(6000)
    expect(sessionDurationSec({ startedAt: '2026-12-07T10:00:00.000Z', endedAt: null })).toBeNull()
    expect(workRestTotals([makeLog({ workSec: 240, restSec: 180 }), makeLog({ workSec: 240, restSec: null })])).toEqual({ workSec: 480, restSec: 180 })
  })

  it('lists categories of a session', () => {
    const byId = Object.fromEntries(seedExercises.map((e) => [e.id, e]))
    expect(sessionCategories(seedFirstWorkout.items, byId)).toEqual(['Cardio'])
    const squat = seedExercises.find((e) => e.name === 'Back Squat')!
    expect(sessionCategories([], byId, [makeLog({ exerciseId: squat.id }), makeLog({ exerciseId: SEED_IDS.airbike })])).toEqual(['Strength', 'Cardio'])
  })

  it('formats values per mode', () => {
    expect(formatSetValues('weighted', { reps: 8, weightKg: 80, rpe: 8 })).toBe('8 × 80 kg · RPE 8')
    expect(formatSetValues('reps', { reps: 12 })).toBe('12 reps')
    expect(formatSetValues('distance', { distanceM: 2000, durationSec: 480 })).toBe('2 km in 8:00 (2:00 /500 m)')
    expect(formatSetValues('distance', { distanceM: 2000 })).toBe('2 km')
    expect(formatSetValues('duration', { durationSec: 240, intensity: '85–95 % HRmax' })).toBe('4:00 · 85–95 % HRmax')
    expect(formatSetValues('duration', { distanceM: 1200, calories: 50, avgWatts: 210 })).toBe('1.2 km · 50 kcal · 210 W')
    expect(formatSetValues('hold', { durationSec: 45 })).toBe('0:45')
    expect(formatSetValues('climb', { grade: '6a', attempts: 3, sent: true })).toBe('6a · 3 attempts · sent')
    expect(formatSetValues('reps', {})).toBe('–')
  })

  it('lists editable fields and merges changes', () => {
    expect(actualFields('duration')).toEqual(['durationSec', 'distanceM', 'calories', 'avgWatts'])
    expect(actualFields('climb')).toContain('sent')
    expect(applyActualChanges({ reps: 8, weightKg: 80, rpe: 7 }, { reps: 6, rpe: null })).toEqual({ reps: 6, weightKg: 80 })
    expect(applyActualChanges({ grade: '6a' }, { grade: '', sent: false })).toEqual({ sent: false })
  })
})
