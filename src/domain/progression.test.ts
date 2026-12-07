import { describe, expect, it } from 'vitest'
import { defaultConfig, generateSets, roundToIncrement, workingTargets } from './progression'
import type { PlannedSet, ProgressionConfig } from './types'

const pairs = (sets: PlannedSet[]) => sets.filter((s) => s.type === 'work').map((s) => [s.weightKg, s.reps])

describe('roundToIncrement', () => {
  it('rounds to the nearest increment', () => {
    expect(roundToIncrement(71, 2.5)).toBe(70)
    expect(roundToIncrement(71.3, 2.5)).toBe(72.5)
    expect(roundToIncrement(77.5, 2.5)).toBe(77.5)
    expect(roundToIncrement(43, 5)).toBe(45)
    expect(roundToIncrement(0.7 * 105, 1.25)).toBe(73.75)
  })
  it('avoids float noise', () => {
    expect(roundToIncrement(0.1 * 3, 0.1)).toBe(0.3)
  })
  it('returns the value unchanged for a non-positive increment', () => {
    expect(roundToIncrement(71.3, 0)).toBe(71.3)
  })
})

describe('generateSets — SPEC §3 defaults (max 100 kg, 4 sets)', () => {
  it('flat: 80 / 80 / 80 / 80', () => {
    expect(pairs(generateSets(defaultConfig('flat'), 100, 2.5)).map(([w]) => w)).toEqual([80, 80, 80, 80])
  })
  it('progressive: 70×10, 75×8, 80×6, 85×4', () => {
    expect(pairs(generateSets(defaultConfig('progressive'), 100, 2.5))).toEqual([
      [70, 10],
      [75, 8],
      [80, 6],
      [85, 4],
    ])
  })
  it('degressive: 85×4, 80×6, 75×8, 70×10', () => {
    expect(pairs(generateSets(defaultConfig('degressive'), 100, 2.5))).toEqual([
      [85, 4],
      [80, 6],
      [75, 8],
      [70, 10],
    ])
  })
  it('pyramid: 70×8, 80×5, 85×3, 75×6', () => {
    expect(pairs(generateSets(defaultConfig('pyramid'), 100, 2.5))).toEqual([
      [70, 8],
      [80, 5],
      [85, 3],
      [75, 6],
    ])
  })
  it('custom: uses the typed % and reps', () => {
    const config: ProgressionConfig = { ...defaultConfig('custom'), custom: [{ pct: 50, reps: 12 }, { pct: 90, reps: 2 }] }
    expect(pairs(generateSets(config, 100, 2.5))).toEqual([
      [50, 12],
      [90, 2],
    ])
  })
  it('stores pctOfMax and type on every set, ids are unique', () => {
    const sets = generateSets(defaultConfig('progressive'), 100, 2.5)
    expect(sets.map((s) => s.pctOfMax)).toEqual([70, 75, 80, 85])
    expect(sets.every((s) => s.type === 'work')).toBe(true)
    expect(new Set(sets.map((s) => s.id)).size).toBe(4)
  })
})

describe('generateSets — rules', () => {
  it('pyramid with 5 sets climbs to the top then comes down', () => {
    const w = pairs(generateSets({ ...defaultConfig('pyramid'), workSets: 5 }, 100, 2.5)).map(([w]) => w as number)
    // ladder 70 / 73.75 / 77.5 / 81.25 / 85 % → up on even rungs, down on odd ones
    expect(w).toEqual([70, 77.5, 85, 82.5, 75])
    const top = w.indexOf(Math.max(...w))
    expect(w.slice(0, top + 1)).toEqual([...w.slice(0, top + 1)].sort((a, b) => a - b))
    expect(w.slice(top)).toEqual([...w.slice(top)].sort((a, b) => b - a))
  })
  it('rounds weights to the exercise increment', () => {
    const sets = generateSets(defaultConfig('progressive'), 93, 5)
    expect(pairs(sets).map(([w]) => w)).toEqual([65, 70, 75, 80])
  })
  it('respects adjusted start/end % and reps', () => {
    const config = { ...defaultConfig('progressive'), workSets: 3, startPct: 60, endPct: 80, startReps: 12, endReps: 6 }
    expect(pairs(generateSets(config, 100, 2.5))).toEqual([
      [60, 12],
      [70, 9],
      [80, 6],
    ])
  })
  it('generates warm-ups below the first working set (40/60/80 %, falling reps)', () => {
    const sets = generateSets({ ...defaultConfig('flat'), warmupSets: 3 }, 100, 2.5)
    const warmups = sets.filter((s) => s.type === 'warmup')
    expect(sets.slice(0, 3)).toEqual(warmups)
    // first working set is 80 kg → 32→32.5, 48→47.5, 64→65
    expect(warmups.map((s) => s.weightKg)).toEqual([32.5, 47.5, 65])
    const reps = warmups.map((s) => s.reps as number)
    expect(reps[0]).toBeGreaterThan(reps[1])
    expect(reps[1]).toBeGreaterThan(reps[2])
    expect(warmups.every((s) => (s.weightKg as number) < 80)).toBe(true)
  })
  it('a single warm-up is at 60 % of the first set', () => {
    const sets = generateSets({ ...defaultConfig('flat'), warmupSets: 1 }, 100, 2.5)
    expect(sets[0]).toMatchObject({ type: 'warmup', weightKg: 47.5, pctOfMax: 48 })
  })
  it('leaves weights undefined without a max, but keeps % and reps', () => {
    const sets = generateSets(defaultConfig('progressive'), null, 2.5)
    expect(sets.map((s) => s.weightKg)).toEqual([undefined, undefined, undefined, undefined])
    expect(sets.map((s) => s.reps)).toEqual([10, 8, 6, 4])
    expect(sets[0]).not.toHaveProperty('weightKg')
  })
  it('keeps overridden sets and previous ids on regeneration', () => {
    const first = generateSets(defaultConfig('progressive'), 100, 2.5)
    const edited = first.map((s, i) => (i === 1 ? { ...s, weightKg: 77.5, reps: 7, overridden: true } : s))
    const again = generateSets(defaultConfig('progressive'), 110, 2.5, edited)
    expect(again.map((s) => s.id)).toEqual(first.map((s) => s.id))
    expect(again[1]).toEqual(edited[1])
    expect(again[0].weightKg).toBe(77.5) // 70 % of 110
    expect(again[3].weightKg).toBe(92.5) // 85 % of 110 = 93.5 → 92.5
  })
  it('adds new ids when the set count grows and drops extra sets when it shrinks', () => {
    const first = generateSets(defaultConfig('flat'), 100, 2.5)
    const more = generateSets({ ...defaultConfig('flat'), workSets: 5 }, 100, 2.5, first)
    expect(more.slice(0, 4).map((s) => s.id)).toEqual(first.map((s) => s.id))
    expect(more).toHaveLength(5)
    const fewer = generateSets({ ...defaultConfig('flat'), workSets: 2 }, 100, 2.5, first)
    expect(fewer.map((s) => s.id)).toEqual(first.slice(0, 2).map((s) => s.id))
  })
  it('keeps previous cooldown sets at the end', () => {
    const cooldown: PlannedSet = { id: 'cd', type: 'cooldown', reps: 15, weightKg: 40 }
    const sets = generateSets(defaultConfig('flat'), 100, 2.5, [cooldown])
    expect(sets.at(-1)).toEqual(cooldown)
    expect(sets).toHaveLength(5)
  })
  it('workingTargets: flat ignores endPct', () => {
    expect(workingTargets({ ...defaultConfig('flat'), endPct: 95, workSets: 2 })).toEqual([
      { pct: 80, reps: 5 },
      { pct: 80, reps: 5 },
    ])
  })
})
