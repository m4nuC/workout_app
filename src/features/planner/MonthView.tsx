import { DndContext, DragOverlay, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, IconButton } from '@/ui'
import { formatDateLong } from '@/domain/format'
import type { Occurrence, Workout } from '@/domain/types'
import { addMonthsToKey, formatMonth, monthGrid, monthKeyOf, WEEKDAY_LABELS, type PlanStatus } from './planLogic'
import { STATUS_BG, STATUS_LABEL, STATUS_TEXT } from './StatusBadge'
import { workoutName, type PlanRange } from './usePlanner'

interface CellEntry {
  key: string
  name: string
  status: PlanStatus | 'skipped'
  /** Set when the entry can be moved to another day (planned or missed). */
  movable?: Occurrence
}

interface DragData {
  occurrence: Occurrence
  name: string
}

export interface MonthViewProps {
  month: string // 'YYYY-MM'
  today: string
  plan: PlanRange | undefined
  workouts: Record<string, Workout> | undefined
  onMonthChange: (month: string) => void
  onSelectDay: (date: string) => void
  /** Drag and drop: move a planned / missed workout to another day (today or later). */
  onMove?: (occurrence: Occurrence, date: string) => void
}

/**
 * Monday-first month grid: planned (future), done / missed (past), today highlighted.
 * A planned or missed workout can be dragged to another day (mouse: drag;
 * touch: press and hold, then drag).
 */
export function MonthView({ month, today, plan, workouts, onMonthChange, onSelectDay, onMove }: MonthViewProps) {
  const weeks = monthGrid(month)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)
  const [dragging, setDragging] = useState<DragData | null>(null)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  )
  const canDropOn = (date: string) => !!dragging && date >= today && date !== dragging.occurrence.date

  const entriesFor = (date: string): CellEntry[] => {
    const info = plan?.days[date]
    if (!info) return []
    const out: CellEntry[] = info.planned.map((e, i) => ({
      key: `p${i}`,
      name: workoutName(workouts, e.occurrence.workoutId),
      status: e.status,
      movable: onMove && (e.status === 'planned' || e.status === 'missed') ? e.occurrence : undefined,
    }))
    for (const s of info.unplannedSessions) {
      out.push({ key: s.id, name: s.workoutName, status: s.status === 'active' ? 'active' : 'done' })
    }
    for (const s of plan.skipped.filter((x) => x.date === date)) {
      out.push({ key: `s${s.overrideId}${s.ruleId}`, name: workoutName(workouts, s.workoutId), status: 'skipped' })
    }
    return out
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-1">
        <IconButton icon={<ChevronLeft size={24} />} label="Previous month" onClick={() => onMonthChange(addMonthsToKey(month, -1))} />
        <h2 className="min-w-0 flex-1 text-center text-lg font-bold" aria-live="polite">
          {formatMonth(month)}
        </h2>
        <IconButton icon={<ChevronRight size={24} />} label="Next month" onClick={() => onMonthChange(addMonthsToKey(month, 1))} />
        <Button variant="ghost" onClick={() => onMonthChange(monthKeyOf(today))} disabled={month === monthKeyOf(today)}>
          Today
        </Button>
      </div>

      <div
        className="overflow-hidden rounded-2xl border border-line"
        onTouchStart={(e) => {
          const t = e.touches[0]
          touch.current = { x: t.clientX, y: t.clientY }
          dragged.current = false
        }}
        onTouchEnd={(e) => {
          const start = touch.current
          touch.current = null
          if (!start || dragged.current) return
          const t = e.changedTouches[0]
          const dx = t.clientX - start.x
          const dy = t.clientY - start.y
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) onMonthChange(addMonthsToKey(month, dx < 0 ? 1 : -1))
        }}
      >
        <div className="grid grid-cols-7 border-b border-line bg-surface text-center text-xs font-semibold uppercase text-muted">
          {WEEKDAY_LABELS.map((d) => (
            <div key={d} className="py-2">
              {d}
            </div>
          ))}
        </div>
        <DndContext
          sensors={sensors}
          onDragStart={(e) => {
            dragged.current = true
            setDragging((e.active.data.current as DragData | undefined) ?? null)
          }}
          onDragCancel={() => setDragging(null)}
          onDragEnd={(e) => {
            const data = e.active.data.current as DragData | undefined
            const date = e.over ? String(e.over.id) : null
            setDragging(null)
            if (data && date && date >= today && date !== data.occurrence.date) onMove?.(data.occurrence, date)
          }}
        >
          <div className="grid grid-cols-7 gap-px bg-line" role="group" aria-label={formatMonth(month)}>
            {weeks.flat().map((date) => (
              <DayCell
                key={date}
                date={date}
                inMonth={monthKeyOf(date) === month}
                isToday={date === today}
                entries={entriesFor(date)}
                dropState={!dragging ? 'idle' : canDropOn(date) ? 'target' : 'blocked'}
                onSelect={() => onSelectDay(date)}
              />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {dragging && (
              <span className="inline-block max-w-48 truncate rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accent-fg shadow-lg">
                {dragging.name}
              </span>
            )}
          </DragOverlay>
        </DndContext>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
        {(['planned', 'done', 'missed', 'active', 'skipped'] as const).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className={clsx('size-2.5 rounded-full', STATUS_BG[s])} aria-hidden="true" />
            {STATUS_LABEL[s]}
          </li>
        ))}
      </ul>
      {onMove && (
        <p className="text-xs text-muted">
          Drag a planned workout to another day to move it<span className="md:hidden"> (press and hold, then drag)</span>.
        </p>
      )}
    </div>
  )
}

interface DayCellProps {
  date: string
  inMonth: boolean
  isToday: boolean
  entries: CellEntry[]
  dropState: 'idle' | 'target' | 'blocked'
  onSelect: () => void
}

function DayCell({ date, inMonth, isToday, entries, dropState, onSelect }: DayCellProps) {
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: date })
  // Dragging the cell itself moves its first movable workout — on a phone the
  // entries are thin bars, so the whole cell is the handle.
  const first = entries.find((e) => e.movable)
  const drag = useDraggable({
    id: `cell:${date}`,
    disabled: !first,
    data: first ? ({ occurrence: first.movable!, name: first.name } satisfies DragData) : undefined,
  })
  const label = [
    formatDateLong(date) + (isToday ? ', today' : ''),
    ...entries.map((e) => `${e.name}: ${STATUS_LABEL[e.status].toLowerCase()}`),
  ].join('. ')
  return (
    <button
      ref={(el) => {
        setDropRef(el)
        drag.setNodeRef(el)
      }}
      {...drag.listeners}
      type="button"
      data-date={date}
      aria-label={label}
      onClick={onSelect}
      style={{ WebkitTouchCallout: 'none' }}
      className={clsx(
        'flex min-h-16 min-w-0 select-none flex-col items-stretch gap-1 p-1 text-left transition hover:bg-surface-2 md:min-h-24 md:p-1.5',
        inMonth ? 'bg-surface' : 'bg-bg text-muted/60',
        isToday && 'ring-2 ring-inset ring-accent',
        dropState === 'blocked' && 'opacity-40',
        dropState === 'target' && isOver && 'bg-surface-2 ring-2 ring-inset ring-accent',
      )}
    >
      <span
        className={clsx(
          'inline-flex size-6 items-center justify-center self-start rounded-full text-sm font-semibold tabular-nums',
          isToday && 'bg-accent text-accent-fg',
        )}
      >
        {Number(date.slice(8))}
      </span>
      {/* Phone: coloured bars. ≥ md: names. */}
      <span className="flex flex-col gap-0.5 md:hidden" aria-hidden="true">
        {entries.slice(0, 3).map((e) => (
          <span key={e.key} className={clsx('h-1.5 rounded-full', STATUS_BG[e.status], !inMonth && 'opacity-50')} />
        ))}
        {entries.length > 3 && <span className="text-[10px] leading-none text-muted">+{entries.length - 3}</span>}
      </span>
      <span className="hidden flex-col gap-0.5 md:flex" aria-hidden="true">
        {entries.slice(0, 3).map((e) => (
          <EntryChip key={e.key} id={`${date}:${e.key}`} entry={e} inMonth={inMonth} />
        ))}
        {entries.length > 3 && <span className="text-xs text-muted">+{entries.length - 3} more</span>}
      </span>
    </button>
  )
}

/** Desktop entry label; draggable on its own when the workout can be moved. */
function EntryChip({ id, entry, inMonth }: { id: string; entry: CellEntry; inMonth: boolean }) {
  const drag = useDraggable({
    id,
    disabled: !entry.movable,
    data: entry.movable ? ({ occurrence: entry.movable, name: entry.name } satisfies DragData) : undefined,
  })
  return (
    <span
      ref={drag.setNodeRef}
      {...drag.listeners}
      data-movable={entry.movable ? 'true' : undefined}
      className={clsx(
        'truncate rounded border-l-2 bg-surface-2 px-1 text-xs leading-5',
        STATUS_TEXT[entry.status],
        entry.status === 'skipped' && 'line-through',
        !inMonth && 'opacity-60',
        entry.movable && 'cursor-grab',
        drag.isDragging && 'opacity-40',
      )}
      style={{ borderLeftColor: 'currentColor' }}
    >
      {entry.name}
    </span>
  )
}
