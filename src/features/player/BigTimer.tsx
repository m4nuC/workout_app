import clsx from 'clsx'
import { formatDuration } from '@/domain'

export type TimerTone = 'work' | 'rest' | 'overrun' | 'paused'

const toneClass: Record<TimerTone, string> = {
  work: 'text-fg',
  rest: 'text-rest',
  overrun: 'text-danger',
  paused: 'text-muted',
}

/** Huge clock readable at arm's length. `seconds` is shown as m:ss / h:mm:ss. */
export function BigTimer({ seconds, tone, prefix = '', label }: { seconds: number; tone: TimerTone; prefix?: string; label: string }) {
  const text = prefix + formatDuration(Math.max(0, seconds))
  // Fit the width of a phone: fewer characters → bigger digits.
  const vw = text.length <= 4 ? 30 : text.length <= 5 ? 25 : text.length <= 6 ? 21 : 18
  return (
    <div
      role="timer"
      aria-label={label}
      data-testid="big-timer"
      className={clsx('font-bold leading-none tabular-nums tracking-tight', toneClass[tone])}
      style={{ fontSize: `min(${vw}vw, ${(vw / 30) * 13}rem)` }}
    >
      {text}
    </div>
  )
}
