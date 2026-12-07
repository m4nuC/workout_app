// Test helpers to build rows quickly. Usable by every feature's tests.
import type { SetLog, SetValues } from '../domain/types'

let n = 0

export function makeLog(values: Partial<SetLog> & { actual?: SetValues } = {}): SetLog {
  n++
  const completedAt = values.completedAt ?? '2026-12-01T10:00:00.000Z'
  return {
    id: `log-${n}`,
    createdAt: completedAt,
    updatedAt: completedAt,
    deletedAt: null,
    dirty: 0,
    sessionId: 's1',
    exerciseId: 'ex1',
    blockId: 'b1',
    setId: `set-${n}`,
    round: 1,
    order: n,
    setType: 'work',
    mode: 'weighted',
    planned: {},
    actual: {},
    workSec: 30,
    restSec: null,
    startedAt: completedAt,
    completedAt,
    skipped: false,
    note: '',
    ...values,
  }
}
