import { describe, expect, it } from 'vitest'
import {
  addDaysToKey,
  formatDateShort,
  formatDistance,
  formatDuration,
  formatDurationHuman,
  formatPace,
  formatWeight,
  fromDateKey,
  parseDuration,
  toDateKey,
  todayKey,
} from './format'

describe('formatDuration', () => {
  it('formats m:ss and h:mm:ss', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(65)).toBe('1:05')
    expect(formatDuration(240)).toBe('4:00')
    expect(formatDuration(3725)).toBe('1:02:05')
    expect(formatDuration(59.9)).toBe('0:59')
  })
  it('shows overrun with a minus sign', () => {
    expect(formatDuration(-5)).toBe('-0:05')
    expect(formatDuration(-75)).toBe('-1:15')
  })
})

describe('formatDurationHuman', () => {
  it('formats readable durations', () => {
    expect(formatDurationHuman(6000)).toBe('1 h 40 min')
    expect(formatDurationHuman(3600)).toBe('1 h')
    expect(formatDurationHuman(2700)).toBe('45 min')
    expect(formatDurationHuman(90)).toBe('1 min 30 s')
    expect(formatDurationHuman(30)).toBe('30 s')
  })
})

describe('parseDuration', () => {
  it('parses mm:ss, h:mm:ss and plain minutes', () => {
    expect(parseDuration('4:00')).toBe(240)
    expect(parseDuration('0:30')).toBe(30)
    expect(parseDuration('90:00')).toBe(5400)
    expect(parseDuration('1:02:05')).toBe(3725)
    expect(parseDuration('4')).toBe(240)
    expect(parseDuration('1.5')).toBe(90)
    expect(parseDuration(' 3:15 ')).toBe(195)
  })
  it('rejects empty or invalid input', () => {
    expect(parseDuration('')).toBeNull()
    expect(parseDuration('abc')).toBeNull()
    expect(parseDuration('1:75')).toBeNull()
    expect(parseDuration('1:2:3:4')).toBeNull()
    expect(parseDuration('-1:00')).toBeNull()
  })
  it('round-trips with formatDuration', () => {
    for (const s of [0, 5, 59, 60, 61, 599, 3599, 3600, 7322]) expect(parseDuration(formatDuration(s))).toBe(s)
  })
})

describe('units', () => {
  it('formatWeight trims decimals', () => {
    expect(formatWeight(80)).toBe('80 kg')
    expect(formatWeight(82.5)).toBe('82.5 kg')
    expect(formatWeight(73.75)).toBe('73.75 kg')
  })
  it('formatDistance switches to km at 1000 m', () => {
    expect(formatDistance(800)).toBe('800 m')
    expect(formatDistance(2000)).toBe('2 km')
    expect(formatDistance(5250)).toBe('5.25 km')
  })
  it('formatPace per km and per 500 m', () => {
    expect(formatPace(480, 2000, 500)).toBe('2:00 /500 m')
    expect(formatPace(1500, 5000)).toBe('5:00 /km')
    expect(formatPace(100, 0)).toBe('–')
  })
})

describe('date keys', () => {
  it('toDateKey uses the local calendar day', () => {
    expect(toDateKey(new Date(2026, 11, 7, 23, 59))).toBe('2026-12-07')
    expect(toDateKey(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01')
    expect(toDateKey('2026-12-07')).toBe('2026-12-07')
    expect(toDateKey(new Date(2026, 11, 7, 12).toISOString())).toBe('2026-12-07')
  })
  it('fromDateKey gives local midnight', () => {
    const d = fromDateKey('2026-12-07')
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 7, 0])
  })
  it('addDaysToKey crosses months/years', () => {
    expect(addDaysToKey('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDaysToKey('2026-03-01', -1)).toBe('2026-02-28')
  })
  it('todayKey and formatDateShort', () => {
    expect(todayKey(new Date(2026, 11, 6, 10))).toBe('2026-12-06')
    expect(formatDateShort('2026-12-07')).toBe('Mon 7 Dec')
  })
})
