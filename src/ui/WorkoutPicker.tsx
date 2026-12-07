import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useWorkouts } from '../db/workouts'
import type { Workout } from '../domain/types'
import { EmptyState } from './EmptyState'
import { Input } from './Input'
import { Modal } from './Modal'

export interface WorkoutPickerProps {
  open: boolean
  onClose: () => void
  onPick: (workout: Workout) => void // the picker closes itself after a pick
  title?: string
}

/** Modal: search + pick one workout template. */
export function WorkoutPicker({ open, onClose, onPick, title = 'Pick a workout' }: WorkoutPickerProps) {
  const workouts = useWorkouts()
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (!open) return
    setQuery('')
  }, [open])
  const q = query.trim().toLowerCase()
  const shown = (workouts ?? []).filter((w) => !q || w.name.toLowerCase().includes(q))

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Input aria-label="Search workouts" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-10" autoFocus />
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        </div>
        {workouts && shown.length === 0 ? (
          <EmptyState title="No workout found" message="Create workouts in Workouts." />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {shown.map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(w)
                    onClose()
                  }}
                  className="flex min-h-14 w-full flex-col justify-center rounded-lg px-2 py-2 text-left hover:bg-surface-2"
                >
                  <span className="font-semibold">{w.name}</span>
                  {w.note && <span className="truncate text-sm text-muted">{w.note}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
