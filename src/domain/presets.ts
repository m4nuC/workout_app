// Interval presets: fill a block's sets and rests in one tap. SPEC §4.
import type { Block } from './types'
import { newPlannedSet } from './workout'

export type PresetId = 'norwegian4x4' | 'tabata' | 'emom'

/** The parts of a Block a preset sets (merge into an existing block). */
export type BlockFragment = Pick<Block, 'sets' | 'restBetweenSetsSec' | 'activeRest' | 'restIntensity' | 'note'>

export const INTERVAL_PRESETS: { id: PresetId; name: string; description: string }[] = [
  { id: 'norwegian4x4', name: 'Norwegian 4×4', description: '4 × 4 min at 85–95 % HRmax, 3 min active rest' },
  { id: 'tabata', name: 'Tabata', description: '8 × 20 s all-out, 10 s rest' },
  { id: 'emom', name: 'EMOM', description: 'Every minute on the minute (10 × 1 min by default)' },
]

export function presetFragment(id: PresetId, options: { minutes?: number } = {}): BlockFragment {
  switch (id) {
    case 'norwegian4x4':
      return {
        sets: Array.from({ length: 4 }, () => newPlannedSet('work', { durationSec: 240, intensity: '85–95 % HRmax' })),
        restBetweenSetsSec: 180,
        activeRest: true,
        restIntensity: 'Easy pedalling',
        note: '',
      }
    case 'tabata':
      return {
        sets: Array.from({ length: 8 }, () => newPlannedSet('work', { durationSec: 20, intensity: 'All-out' })),
        restBetweenSetsSec: 10,
        activeRest: false,
        restIntensity: '',
        note: '',
      }
    case 'emom': {
      const minutes = Math.max(1, Math.floor(options.minutes ?? 10))
      return {
        sets: Array.from({ length: minutes }, () => newPlannedSet('work', { durationSec: 60 })),
        restBetweenSetsSec: 0,
        activeRest: false,
        restIntensity: '',
        note: 'Every minute: do the work, rest for the remainder of the minute.',
      }
    }
  }
}

/** Return a copy of the block with the preset applied (exercise, id, rest after are kept). */
export function applyPreset(block: Block, id: PresetId, options?: { minutes?: number }): Block {
  const fragment = presetFragment(id, options)
  return { ...block, ...fragment, note: block.note || fragment.note, progression: null }
}
