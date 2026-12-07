import { Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useExercises } from '../db/exercises'
import { TRACKING_MODES, type Exercise, type TrackingMode } from '../domain/types'
import { Chip } from './Chip'
import { EmptyState } from './EmptyState'
import { Input } from './Input'
import { Modal } from './Modal'

export interface ExercisePickerProps {
  open: boolean
  onClose: () => void
  onPick: (exercise: Exercise) => void // the picker closes itself after a pick
  title?: string
  modes?: TrackingMode[] // only show these tracking modes
}

const modeLabel = (mode: TrackingMode) => TRACKING_MODES.find((m) => m.id === mode)?.label ?? mode

/** Modal: search + category filter + pick one exercise from the library. */
export function ExercisePicker({ open, onClose, onPick, title = 'Pick an exercise', modes }: ExercisePickerProps) {
  const exercises = useExercises()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setQuery('')
      setCategory(null)
  }, [open])

  const available = useMemo(() => (exercises ?? []).filter((e) => !modes || modes.includes(e.mode)), [exercises, modes])
  const categories = useMemo(() => [...new Set(available.map((e) => e.category))].sort(), [available])
  const q = query.trim().toLowerCase()
  const shown = available.filter(
    (e) => (!category || e.category === category) && (!q || e.name.toLowerCase().includes(q) || e.tags.some((t) => t.toLowerCase().includes(q))),
  )

  const pick = (e: Exercise) => {
    onPick(e)
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Input aria-label="Search exercises" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-10" autoFocus />
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        </div>
        {categories.length > 1 && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            <Chip selected={category === null} onClick={() => setCategory(null)}>
              All
            </Chip>
            {categories.map((c) => (
              <Chip key={c} selected={category === c} onClick={() => setCategory(category === c ? null : c)}>
                {c}
              </Chip>
            ))}
          </div>
        )}
        {exercises && shown.length === 0 ? (
          <EmptyState title="No exercise found" message="Create exercises in the Library." />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {shown.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => pick(e)} className="flex min-h-14 w-full flex-col justify-center rounded-lg px-2 py-2 text-left hover:bg-surface-2">
                  <span className="font-semibold">{e.name}</span>
                  <span className="text-sm text-muted">
                    {e.category} · {modeLabel(e.mode)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
