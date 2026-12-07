import { describe, expect, it } from 'vitest'
import { applyPreset, INTERVAL_PRESETS, presetFragment } from './presets'
import { buildTimeline } from './timeline'
import { newBlock } from './workout'

describe('interval presets', () => {
  it('lists the three presets', () => {
    expect(INTERVAL_PRESETS.map((p) => p.id)).toEqual(['norwegian4x4', 'tabata', 'emom'])
  })

  it('Norwegian 4×4: 4 × 4 min, 3 min active rest', () => {
    const f = presetFragment('norwegian4x4')
    expect(f.sets.map((s) => s.durationSec)).toEqual([240, 240, 240, 240])
    expect(f.sets.every((s) => s.type === 'work' && s.intensity === '85–95 % HRmax')).toBe(true)
    expect(f).toMatchObject({ restBetweenSetsSec: 180, activeRest: true, restIntensity: 'Easy pedalling' })
  })

  it('Tabata: 8 × 20 s, 10 s rest', () => {
    const f = presetFragment('tabata')
    expect(f.sets.map((s) => s.durationSec)).toEqual(Array(8).fill(20))
    expect(f.restBetweenSetsSec).toBe(10)
  })

  it('EMOM: N one-minute sets (default 10)', () => {
    expect(presetFragment('emom').sets).toHaveLength(10)
    expect(presetFragment('emom', { minutes: 12 }).sets.map((s) => s.durationSec)).toEqual(Array(12).fill(60))
  })

  it('gives fresh set ids every call', () => {
    const a = presetFragment('tabata').sets.map((s) => s.id)
    const b = presetFragment('tabata').sets.map((s) => s.id)
    expect(new Set([...a, ...b]).size).toBe(16)
  })

  it('applyPreset keeps the block identity and makes an auto-advancing interval block', () => {
    const block = newBlock('bike', { restAfterSec: 90, progression: null })
    const applied = applyPreset(block, 'norwegian4x4')
    expect(applied).toMatchObject({ id: block.id, exerciseId: 'bike', restAfterSec: 90, kind: 'block' })
    const steps = buildTimeline([applied], { bike: { name: 'Bike', mode: 'duration' } })
    expect(steps).toHaveLength(7)
    expect(steps.every((s) => s.auto)).toBe(true)
  })
})
