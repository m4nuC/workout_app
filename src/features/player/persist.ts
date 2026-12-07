// Apply machine effects to Dexie: player state + set logs in one transaction,
// idempotent (a log is keyed by session + timeline position), so a re-run
// after a reload never duplicates logs.
import { addSetLog, db, listSetLogsForSession, updateSession, updateSetLog } from '@/db'
import type { PlayerState, SetLog, Step } from '@/domain'
import type { PlayerEffect } from './machine'

const iso = (ms: number) => new Date(ms).toISOString()

export async function persistPlayer(sessionId: string, state: PlayerState, effects: PlayerEffect[], timeline: Step[]): Promise<void> {
  const logEffects = effects.filter((e) => e.type === 'logWork' || e.type === 'logRest')
  await db.transaction('rw', db.sessions, db.setLogs, async () => {
    await updateSession(sessionId, { player: state })
    if (logEffects.length === 0) return
    const existing = await listSetLogsForSession(sessionId)
    const byOrder = new Map<number, SetLog>(existing.map((l) => [l.order, l]))
    for (const e of logEffects) {
      if (e.type === 'logWork') {
        const step = timeline[e.stepIndex]
        if (!step) continue
        const prev = byOrder.get(e.stepIndex)
        const values = {
          planned: e.planned,
          actual: e.actual,
          workSec: e.workSec,
          restSec: null,
          startedAt: iso(e.startedAtMs),
          completedAt: iso(e.endedAtMs),
          skipped: e.skipped,
        }
        if (prev) {
          if (e.onlyIfMissing) continue
          await updateSetLog(prev.id, values)
          byOrder.set(e.stepIndex, { ...prev, ...values })
        } else {
          const log = await addSetLog({
            sessionId,
            exerciseId: step.exerciseId,
            blockId: step.blockId,
            setId: step.setId,
            round: step.round,
            order: step.index,
            setType: step.setType,
            mode: step.mode,
            note: '',
            ...values,
          })
          byOrder.set(e.stepIndex, log)
        }
      } else if (e.type === 'logRest') {
        const prev = byOrder.get(e.workStepIndex)
        if (prev) {
          await updateSetLog(prev.id, { restSec: e.restSec })
          byOrder.set(e.workStepIndex, { ...prev, restSec: e.restSec })
        }
      }
    }
  })
}
