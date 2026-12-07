import { describe, expect, it } from 'vitest'
import type { Exercise } from '@/domain/types'
import { makeLog } from '@/test/factories'
import {
  addTags,
  allTags,
  categoryOptions,
  filterExercises,
  fitWithin,
  formatMetric,
  formatSetValues,
  groupLogsBySession,
  moveItem,
  normalizeVideoUrl,
  parseTags,
  sortOrderChanges,
  standardDistances,
  youTubeEmbedUrl,
  youTubeId,
  youTubeStart,
} from './logic'

const ex = (name: string, values: Partial<Exercise> = {}): Exercise => ({
  id: name,
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
  dirty: 0,
  name,
  category: 'Strength',
  mode: 'weighted',
  description: '',
  tags: [],
  videoUrl: null,
  maxWeightKg: null,
  loadIncrementKg: 2.5,
  perSide: false,
  ...values,
})

describe('filterExercises', () => {
  const list = [
    ex('Back Squat', { tags: ['barbell'] }),
    ex('Bench Press', { tags: ['Barbell', 'bench'] }),
    ex('Plank', { category: 'Mobility', mode: 'hold' }),
    ex('Elliptical', { category: 'Cardio', mode: 'duration', tags: ['machine'] }),
  ]
  const names = (f: Partial<Parameters<typeof filterExercises>[1]>) => filterExercises(list, { query: '', category: null, tag: null, ...f }).map((e) => e.name)

  it('returns everything without filters', () => expect(names({})).toHaveLength(4))
  it('searches name, tags, category and mode, all words must match', () => {
    expect(names({ query: 'squat' })).toEqual(['Back Squat'])
    expect(names({ query: 'machine' })).toEqual(['Elliptical'])
    expect(names({ query: 'mobility' })).toEqual(['Plank'])
    expect(names({ query: 'timed hold' })).toEqual(['Plank'])
    expect(names({ query: 'barbell bench' })).toEqual(['Bench Press'])
  })
  it('filters by category and tag (tag case-insensitive)', () => {
    expect(names({ category: 'Cardio' })).toEqual(['Elliptical'])
    expect(names({ tag: 'barbell' })).toEqual(['Back Squat', 'Bench Press'])
    expect(names({ tag: 'barbell', query: 'bench' })).toEqual(['Bench Press'])
    expect(names({ tag: 'barbell', category: 'Cardio' })).toEqual([])
  })
  it('lists distinct tags', () => expect(allTags(list)).toEqual(['barbell', 'bench', 'machine']))
})

describe('categories and tags', () => {
  it('keeps the configured order and appends used extras', () => {
    expect(categoryOptions(['Strength', 'Cardio'], ['Cardio', 'Climbing', null, 'Climbing'])).toEqual(['Strength', 'Cardio', 'Climbing'])
  })
  it('parses and merges tags', () => {
    expect(parseTags(' barbell,  bench ;  squat  rack ,')).toEqual(['barbell', 'bench', 'squat rack'])
    expect(addTags(['Barbell'], ['barbell', 'rack', 'rack'])).toEqual(['Barbell', 'rack'])
  })
})

describe('YouTube links', () => {
  it('extracts the id from common forms', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share',
      'youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ?si=abc',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    ])
      expect(youTubeId(url), url).toBe('dQw4w9WgXcQ')
  })
  it('rejects other sites and bad ids', () => {
    expect(youTubeId('https://vimeo.com/123')).toBeNull()
    expect(youTubeId('https://www.youtube.com/watch?v=short')).toBeNull()
    expect(youTubeId('not a url')).toBeNull()
    expect(youTubeId(null)).toBeNull()
  })
  it('keeps the start time in the embed URL', () => {
    expect(youTubeStart('https://youtu.be/dQw4w9WgXcQ?t=90')).toBe(90)
    expect(youTubeStart('https://youtu.be/dQw4w9WgXcQ?t=1m30s')).toBe(90)
    expect(youTubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ?t=42')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42')
    expect(youTubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
  })
  it('normalizes typed links', () => {
    expect(normalizeVideoUrl('  ')).toBeNull()
    expect(normalizeVideoUrl('youtu.be/dQw4w9WgXcQ')).toBe('https://youtu.be/dQw4w9WgXcQ')
    expect(normalizeVideoUrl('http://example.com/v.mp4')).toBe('http://example.com/v.mp4')
    expect(normalizeVideoUrl('hello')).toBeUndefined()
  })
})

describe('media helpers', () => {
  it('fits images within the max size without upscaling', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(1080, 1920, 1600)).toEqual({ width: 900, height: 1600 })
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 })
  })
  it('moves items and computes sortOrder changes', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moveItem(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b'])
    expect(
      sortOrderChanges([
        { id: 'b', sortOrder: 1 },
        { id: 'a', sortOrder: 0 },
        { id: 'c', sortOrder: 2 },
      ]),
    ).toEqual([
      { id: 'b', sortOrder: 0 },
      { id: 'a', sortOrder: 1 },
    ])
  })
})

describe('history', () => {
  it('groups by session, newest first, logs in order, drops deleted', () => {
    const logs = [
      makeLog({ sessionId: 'old', order: 2, completedAt: '2026-11-01T10:05:00.000Z' }),
      makeLog({ sessionId: 'old', order: 1, completedAt: '2026-11-01T10:00:00.000Z' }),
      makeLog({ sessionId: 'new', order: 1, completedAt: '2026-11-20T18:00:00.000Z' }),
      makeLog({ sessionId: 'new', order: 2, completedAt: '2026-11-20T18:05:00.000Z', deletedAt: '2026-11-21T00:00:00.000Z' }),
    ]
    const groups = groupLogsBySession(logs)
    expect(groups.map((g) => g.sessionId)).toEqual(['new', 'old'])
    expect(groups[0].logs).toHaveLength(1)
    expect(groups[1].logs.map((l) => l.order)).toEqual([1, 2])
    expect(groups[1].date).toBe('2026-11-01')
  })

  it('formats set values per mode', () => {
    expect(formatSetValues('weighted', { weightKg: 82.5, reps: 5, rpe: 8 })).toBe('82.5 kg × 5 · RPE 8')
    expect(formatSetValues('reps', { reps: 12 })).toBe('12 reps')
    expect(formatSetValues('distance', { distanceM: 2000, durationSec: 480 })).toBe('2 km in 8:00 (2:00 /500 m)')
    expect(formatSetValues('duration', { durationSec: 3600, distanceM: 8500, calories: 600, avgWatts: 150 })).toBe('1:00:00 · 8.5 km · 600 kcal · 150 W')
    expect(formatSetValues('hold', { durationSec: 60 })).toBe('1:00 hold')
    expect(formatSetValues('climb', { grade: '6a+', attempts: 1, sent: true })).toBe('6a+ · 1 attempt · sent')
    expect(formatSetValues('reps', {})).toBe('–')
  })

  it('formats chart values by unit', () => {
    expect(formatMetric(95, 's')).toBe('1:35')
    expect(formatMetric(2500, 'm')).toBe('2.5 km')
    expect(formatMetric(100, 'kg')).toBe('100 kg')
    expect(formatMetric(60, 'grade', new Map([[60, '6a']]))).toBe('6a')
  })

  it('lists standard distances, most frequent first', () => {
    const logs = [
      makeLog({ mode: 'distance', actual: { distanceM: 500, durationSec: 100 } }),
      makeLog({ mode: 'distance', actual: { distanceM: 2000, durationSec: 480 } }),
      makeLog({ mode: 'distance', actual: { distanceM: 2000, durationSec: 470 } }),
      makeLog({ mode: 'distance', setType: 'warmup', actual: { distanceM: 1000, durationSec: 300 } }),
    ]
    expect(standardDistances(logs)).toEqual([2000, 500])
  })
})
