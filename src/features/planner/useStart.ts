import { useState } from 'react'
import { useNavigate } from 'react-router'
import { startSession } from '@/db'

/** Start a session (planned, picked or empty) and open the player. */
export function useStart() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const start = async (options: { workoutId?: string; plannedDate?: string } = {}) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const id = await startSession(options)
      navigate(`/play/${id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the session.')
      setBusy(false)
    }
  }
  return { start, busy, error }
}
