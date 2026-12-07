// Web Audio beeps. Oscillators (no files), loud enough to cut through music.
// iOS needs the AudioContext created/resumed inside a user gesture:
// call unlockAudio() from a tap handler (Start button, any tap on the player).

export type Cue = 'tick' | 'go' | 'rest' | 'end'

type Ctx = AudioContext
let ctx: Ctx | null = null

function create(): Ctx | null {
  if (typeof window === 'undefined') return null
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  return AC ? new AC() : null
}

/** Create/resume the context and play a silent buffer (iOS unlock). Must run inside a user gesture. */
export function unlockAudio(): void {
  try {
    ctx ??= create()
    if (!ctx) return
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    const buffer = ctx.createBuffer(1, 1, 22050)
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.connect(ctx.destination)
    src.start(0)
  } catch {
    // Audio is a nice-to-have; never break the player.
  }
}

export function audioReady(): boolean {
  return ctx?.state === 'running'
}

function tone(c: Ctx, freq: number, start: number, dur: number, volume = 0.22, type: OscillatorType = 'square') {
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = type
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01)
  gain.gain.setValueAtTime(volume, start + dur - 0.04)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  osc.connect(gain).connect(c.destination)
  osc.start(start)
  osc.stop(start + dur + 0.02)
}

/**
 * tick: short 880 Hz (3-2-1 countdown)
 * go:   long high 1320 Hz (end of rest / start of work)
 * rest: two falling notes (work done, rest starts)
 * end:  three rising notes (workout complete)
 */
export function playCue(cue: Cue): void {
  const c = ctx
  if (!c || c.state !== 'running') return
  try {
    const t = c.currentTime + 0.01
    switch (cue) {
      case 'tick':
        tone(c, 880, t, 0.15)
        break
      case 'go':
        tone(c, 1320, t, 0.6, 0.25)
        break
      case 'rest':
        tone(c, 784, t, 0.22)
        tone(c, 523, t + 0.25, 0.35)
        break
      case 'end':
        tone(c, 660, t, 0.18)
        tone(c, 880, t + 0.2, 0.18)
        tone(c, 1320, t + 0.4, 0.5, 0.25)
        break
    }
  } catch {
    // ignore
  }
}
