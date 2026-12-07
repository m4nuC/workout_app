// Sortable list of blocks and groups (dnd-kit, touch + mouse + keyboard).
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import clsx from 'clsx'
import { ChevronDown, GripVertical, Repeat } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatDuration, type Block, type Group } from '@/domain'
import { blockSummary, reorder } from './editorModel'
import { exerciseName, modeOf, useEditor } from './editorContext'
import { BlockEditor, GroupEditor } from './ItemEditors'

function useListSensors() {
  return useSensors(
    // Mouse, pen and touch: drags start from the grip handle only (touch-action: none
    // there), so scrolling the list elsewhere keeps working on phones.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
}

export function ItemList() {
  const { items, setItems } = useEditor()
  const sensors = useListSensors()
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over) setItems((it) => reorder(it, String(e.active.id), String(e.over!.id)))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <ol className="flex flex-col gap-3">
          {items.map((item, i) => (
            <Sortable key={item.id} id={item.id}>
              {(handle) =>
                item.kind === 'group' ? <GroupCard group={item} handle={handle} /> : <BlockCard block={item} index={`${i + 1}`} handle={handle} inGroup={false} />
              }
            </Sortable>
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  )
}

function Sortable({ id, children }: { id: string; children: (handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label="Drag to reorder"
      className="flex w-9 shrink-0 cursor-grab touch-none items-center justify-center self-stretch rounded-lg text-muted hover:bg-surface-2 active:cursor-grabbing"
    >
      <GripVertical size={20} />
    </button>
  )
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={clsx('relative', isDragging && 'z-10 opacity-80 shadow-2xl')}
    >
      {children(handle)}
    </li>
  )
}

function BlockCard({ block, index, handle, inGroup }: { block: Block; index: string; handle: ReactNode; inGroup: boolean }) {
  const { exercises, selectedId, select, desktop } = useEditor()
  const selected = selectedId === block.id
  const name = exerciseName(block, exercises)
  return (
    <div
      id={`item-${block.id}`}
      data-testid="block"
      className={clsx('scroll-mt-20 rounded-2xl border bg-surface', selected ? 'border-accent' : 'border-line', inGroup && 'bg-surface-2/50')}
    >
      <div className="flex items-stretch gap-1 p-1 pr-2">
        {handle}
        <button
          type="button"
          aria-expanded={desktop ? undefined : selected}
          aria-pressed={desktop ? selected : undefined}
          onClick={() => select(selected && !desktop ? null : block.id)}
          className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-1 text-left"
        >
          <span className="w-6 shrink-0 text-center text-sm font-semibold text-muted tabular-nums">{index}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold" data-testid="block-name">
              {name}
              {block.note && <span className="font-normal text-muted"> · {block.note}</span>}
            </span>
            <span className="block truncate text-sm text-muted" data-testid="block-summary">
              {blockSummary(block, modeOf(block, exercises))}
              {block.activeRest && block.restBetweenSetsSec > 0 && ` · ${formatDuration(block.restBetweenSetsSec)} active rest`}
            </span>
          </span>
          {!desktop && <ChevronDown size={20} className={clsx('shrink-0 text-muted transition', selected && 'rotate-180')} />}
        </button>
      </div>
      {!desktop && selected && (
        <div className="border-t border-line p-3">
          <BlockEditor block={block} inGroup={inGroup} />
        </div>
      )}
    </div>
  )
}

function GroupCard({ group, handle }: { group: Group; handle: ReactNode }) {
  const { selectedId, select, desktop, setItems } = useEditor()
  const sensors = useListSensors()
  const selected = selectedId === group.id
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over) setItems((it) => reorder(it, String(e.active.id), String(e.over!.id)))
  }
  return (
    <div
      id={`item-${group.id}`}
      data-testid="group"
      className={clsx('scroll-mt-20 rounded-2xl border-2 bg-surface/60', selected ? 'border-accent' : 'border-rest/40')}
    >
      <div className="flex items-stretch gap-1 p-1 pr-2">
        {handle}
        <button
          type="button"
          aria-expanded={desktop ? undefined : selected}
          aria-pressed={desktop ? selected : undefined}
          onClick={() => select(selected && !desktop ? null : group.id)}
          className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-1 text-left"
        >
          <Repeat size={20} className="ml-0.5 shrink-0 text-rest" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold" data-testid="group-name">
              {group.name || 'Group'}
            </span>
            <span className="block truncate text-sm text-muted">
              {group.rounds} round{group.rounds === 1 ? '' : 's'} · {formatDuration(group.restBetweenRoundsSec)} between rounds
            </span>
          </span>
          {!desktop && <ChevronDown size={20} className={clsx('shrink-0 text-muted transition', selected && 'rotate-180')} />}
        </button>
      </div>
      {!desktop && selected && (
        <div className="border-y border-line p-3">
          <GroupEditor group={group} />
        </div>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={group.blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-2 p-2 pt-1">
            {group.blocks.map((b, i) => (
              <Sortable key={b.id} id={b.id}>
                {(h) => <BlockCard block={b} index={String.fromCharCode(97 + (i % 26))} handle={h} inGroup />}
              </Sortable>
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  )
}
