import { describe, expect, it } from 'vitest'
import { makeLog } from '../test/factories'
import { detectNewRecords, epley1RM, gradeRank, recordsFor, seriesFor, suggestIncrement, suggestMaxUpdate } from './records'

const byKey = (records: ReturnType<typeof recordsFor>) => Object.fromEntries(records.map((r) => [r.key, r.value]))

describe('epley1RM', () => {
  it('applies w × (1 + reps/30)', () => {
    expect(epley1RM(100, 10)).toBeCloseTo(133.333, 2)
    expect(epley1RM(80, 5)).toBeCloseTo(93.333, 2)
  })
  it('a single rep is the weight itself; zero/invalid gives 0', () => {
    expect(epley1RM(120, 1)).toBe(120)
    expect(epley1RM(0, 5)).toBe(0)
    expect(epley1RM(100, 0)).toBe(0)
  })
})

describe('recordsFor', () => {
  it('weighted: heaviest, best est. 1RM, most reps at each weight; warm-ups and skipped excluded', () => {
    const logs = [
      makeLog({ actual: { weightKg: 80, reps: 8 } }),
      makeLog({ actual: { weightKg: 80, reps: 10 } }),
      makeLog({ actual: { weightKg: 100, reps: 3 } }),
      makeLog({ setType: 'warmup', actual: { weightKg: 140, reps: 5 } }),
      makeLog({ skipped: true, actual: { weightKg: 150, reps: 5 } }),
    ]
    expect(byKey(recordsFor('weighted', logs))).toEqual({
      heaviestWeight: 100,
      best1RM: 110, // 100 × 1.1
      'mostRepsAtWeight:80': 10,
      'mostRepsAtWeight:100': 3,
    })
    const heaviest = recordsFor('weighted', logs).find((r) => r.key === 'heaviestWeight')!
    expect(heaviest).toMatchObject({ unit: 'kg', logId: logs[2].id, sessionId: 's1', date: '2026-12-01' })
  })

  it('reps: most reps in a set', () => {
    expect(byKey(recordsFor('reps', [makeLog({ actual: { reps: 12 } }), makeLog({ actual: { reps: 15 } })]))).toEqual({ mostReps: 15 })
  })

  it('distance: best (lowest) time per distance', () => {
    const logs = [
      makeLog({ actual: { distanceM: 2000, durationSec: 480 } }),
      makeLog({ actual: { distanceM: 2000, durationSec: 465 } }),
      makeLog({ actual: { distanceM: 500, durationSec: 100 } }),
    ]
    expect(byKey(recordsFor('distance', logs))).toEqual({ 'bestTimeForDistance:2000': 465, 'bestTimeForDistance:500': 100 })
  })

  it('duration: longest distance per duration', () => {
    const logs = [
      makeLog({ actual: { durationSec: 3600, distanceM: 9000 } }),
      makeLog({ actual: { durationSec: 3600, distanceM: 9500 } }),
      makeLog({ actual: { durationSec: 240 } }),
    ]
    const records = recordsFor('duration', logs)
    expect(byKey(records)).toEqual({ 'longestDistanceForDuration:3600': 9500 })
    expect(records[0].label).toBe('Longest distance in 60 min')
  })

  it('hold: longest hold', () => {
    expect(byKey(recordsFor('hold', [makeLog({ actual: { durationSec: 60 } }), makeLog({ actual: { durationSec: 75 } })]))).toEqual({ longestHold: 75 })
  })

  it('climb: hardest grade sent (unsent ignored)', () => {
    const logs = [
      makeLog({ actual: { grade: '6b', sent: true } }),
      makeLog({ actual: { grade: '7a', sent: false } }),
      makeLog({ actual: { grade: '6c+', sent: true } }),
    ]
    const [record] = recordsFor('climb', logs)
    expect(record).toMatchObject({ key: 'hardestGrade', display: '6c+' })
  })

  it('returns nothing for no logs', () => {
    expect(recordsFor('weighted', [])).toEqual([])
  })
})

describe('gradeRank', () => {
  it('orders grades within a scale', () => {
    const font = ['5c', '6a', '6a+', '6b', '6b+', '6c', '6c+', '7a', '7a+', '8a']
    expect(font.map(gradeRank)).toEqual([...font.map(gradeRank)].sort((a, b) => a - b))
    expect(new Set(font.map(gradeRank)).size).toBe(font.length)
    expect(gradeRank('V5')).toBeGreaterThan(gradeRank('V4'))
    expect(gradeRank('5.10a')).toBeLessThan(gradeRank('5.10b'))
    expect(gradeRank('5.11a')).toBeGreaterThan(gradeRank('5.10d'))
    expect(gradeRank('banana')).toBe(-1)
  })
})

describe('seriesFor', () => {
  it('weighted: one point per session, oldest first (top weight, est. 1RM, volume)', () => {
    const logs = [
      makeLog({ sessionId: 'b', completedAt: '2026-12-03T10:00:00Z', actual: { weightKg: 85, reps: 5 } }),
      makeLog({ sessionId: 'a', completedAt: '2026-12-01T10:00:00Z', actual: { weightKg: 80, reps: 5 } }),
      makeLog({ sessionId: 'a', completedAt: '2026-12-01T10:05:00Z', actual: { weightKg: 80, reps: 4 } }),
      makeLog({ sessionId: 'a', setType: 'warmup', actual: { weightKg: 40, reps: 10 } }),
    ]
    const points = seriesFor('weighted', logs)
    expect(points.map((p) => p.sessionId)).toEqual(['a', 'b'])
    expect(points[0]).toMatchObject({ date: '2026-12-01', values: { topWeightKg: 80, est1RM: 93.3, volumeKg: 720 } })
    expect(points[1].values.topWeightKg).toBe(85)
  })

  it('reps: best set and total reps', () => {
    const points = seriesFor('reps', [makeLog({ actual: { reps: 10 } }), makeLog({ actual: { reps: 8 } })])
    expect(points[0].values).toEqual({ bestSet: 10, totalReps: 18 })
  })

  it('distance: the longest set of the session', () => {
    const points = seriesFor('distance', [makeLog({ actual: { distanceM: 2000, durationSec: 470 } }), makeLog({ actual: { distanceM: 500, durationSec: 95 } })])
    expect(points[0].values).toEqual({ distanceM: 2000, timeSec: 470 })
  })

  it('duration: total distance, average watts, total duration', () => {
    const points = seriesFor('duration', [
      makeLog({ actual: { durationSec: 240, distanceM: 1000, avgWatts: 300 } }),
      makeLog({ actual: { durationSec: 240, distanceM: 1100, avgWatts: 320 } }),
    ])
    expect(points[0].values).toEqual({ distanceM: 2100, avgWatts: 310, durationSec: 480 })
  })

  it('hold and climb', () => {
    expect(seriesFor('hold', [makeLog({ actual: { durationSec: 30 } }), makeLog({ actual: { durationSec: 45 } })])[0].values).toEqual({ longestSec: 45 })
    const climb = seriesFor('climb', [makeLog({ actual: { grade: '6a', sent: true } }), makeLog({ actual: { grade: '6c', sent: true } })])[0]
    expect(climb.grade).toBe('6c')
    expect(climb.values.gradeRank).toBe(gradeRank('6c'))
  })

  it('skips sessions without meaningful values', () => {
    expect(seriesFor('weighted', [makeLog({ actual: { reps: 5 } })])).toEqual([])
    expect(seriesFor('duration', [makeLog({ actual: {} })])).toEqual([])
  })
})

describe('detectNewRecords', () => {
  const prev = [
    makeLog({ sessionId: 'old', exerciseId: 'squat', actual: { weightKg: 100, reps: 5 } }),
    makeLog({ sessionId: 'old', exerciseId: 'plank', mode: 'hold', actual: { durationSec: 60 } }),
  ]

  it('reports records that beat the previous best, per exercise', () => {
    const session = [
      makeLog({ sessionId: 'new', exerciseId: 'squat', actual: { weightKg: 105, reps: 3 } }),
      makeLog({ sessionId: 'new', exerciseId: 'plank', mode: 'hold', actual: { durationSec: 50 } }),
    ]
    const found = detectNewRecords(session, prev)
    expect(found.map((r) => [r.exerciseId, r.record.key, r.record.value, r.previous.value])).toEqual([
      ['squat', 'heaviestWeight', 105, 100],
      // est 1RM 105 × 1.1 = 115.5 vs 100 × 1.1667 = 116.7 → not a record
      // first time at 105 kg → nothing to beat
    ])
  })

  it('an equal value is not a new record', () => {
    expect(detectNewRecords([makeLog({ exerciseId: 'plank', mode: 'hold', actual: { durationSec: 60 } })], prev)).toEqual([])
  })

  it('the first session of an exercise sets no new records', () => {
    expect(detectNewRecords([makeLog({ exerciseId: 'bench', actual: { weightKg: 60, reps: 5 } })], prev)).toEqual([])
  })

  it('lower is better for distance times', () => {
    const before = [makeLog({ exerciseId: 'row', mode: 'distance', actual: { distanceM: 2000, durationSec: 480 } })]
    const now = [makeLog({ exerciseId: 'row', mode: 'distance', actual: { distanceM: 2000, durationSec: 470 } })]
    expect(detectNewRecords(now, before)[0].record).toMatchObject({ key: 'bestTimeForDistance:2000', value: 470 })
  })
})

describe('suggestMaxUpdate', () => {
  it('proposes a higher max from the best logged set, rounded to the increment', () => {
    const logs = [makeLog({ actual: { weightKg: 90, reps: 5 } }), makeLog({ actual: { weightKg: 80, reps: 8 } })]
    // 90 × (1 + 5/30) = 105; 80 × (1 + 8/30) = 101.3
    expect(suggestMaxUpdate(100, logs, 2.5)).toMatchObject({ proposedMaxKg: 105, currentMaxKg: 100, fromLogId: logs[0].id, weightKg: 90, reps: 5 })
  })
  it('returns null when nothing beats the current max', () => {
    expect(suggestMaxUpdate(110, [makeLog({ actual: { weightKg: 90, reps: 5 } })], 2.5)).toBeNull()
    expect(suggestMaxUpdate(100, [], 2.5)).toBeNull()
  })
  it('proposes a first max when none is set; ignores warm-ups', () => {
    expect(suggestMaxUpdate(null, [makeLog({ actual: { weightKg: 60, reps: 1 } })], 2.5)?.proposedMaxKg).toBe(60)
    expect(suggestMaxUpdate(null, [makeLog({ setType: 'warmup', actual: { weightKg: 60, reps: 1 } })], 2.5)).toBeNull()
  })
})

describe('suggestIncrement', () => {
  it('proposes +1 increment when every working set hit its reps', () => {
    const logs = [
      makeLog({ planned: { reps: 5 }, actual: { reps: 5 } }),
      makeLog({ planned: { reps: 5 }, actual: { reps: 6 } }),
      makeLog({ setType: 'warmup', planned: { reps: 10 }, actual: { reps: 3 } }),
    ]
    expect(suggestIncrement(logs, 2.5)).toBe(2.5)
  })
  it('returns null when a set fell short, was skipped, or there are no working sets', () => {
    expect(suggestIncrement([makeLog({ planned: { reps: 5 }, actual: { reps: 4 } })], 2.5)).toBeNull()
    expect(suggestIncrement([makeLog({ planned: { reps: 5 }, actual: { reps: 5 }, skipped: true })], 2.5)).toBeNull()
    expect(suggestIncrement([], 2.5)).toBeNull()
  })
})
