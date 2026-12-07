import { useEffect } from 'react'

/**
 * Keep the screen on while `active`. The browser releases the lock when the
 * page is hidden, so it is re-acquired on visibilitychange. Silently does
 * nothing where the API is missing or refused.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    const acquire = async () => {
      if (cancelled || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return
      try {
        const s = await navigator.wakeLock.request('screen')
        if (cancelled) void s.release().catch(() => {})
        else sentinel = s
      } catch {
        // NotAllowedError (no gesture yet, low battery…): retried on next visibility change.
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire()
    }

    void acquire()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      void sentinel?.release().catch(() => {})
    }
  }, [active])
}
