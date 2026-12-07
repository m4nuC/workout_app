// Inline / side-panel editors for one block or one group.
import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, Copy, Link2, Trash2, Unlink, Zap } from 'lucide-react'
import { INTERVAL_PRESETS, TRACKING_MODES, formatDuration, type Block, type Group } from '@/domain'
import { Chip, DurationInput, IconButton, Input, NumberStepper, Switch, TextArea } from '@/ui'
import {
  applyIntervalPreset,
  canGroupWithNext,
  canMove,
  duplicateItem,
  groupWithNext,
  moveItem,
  removeFromGroup,
  removeItem,
  toggleProgression,
  ungroup,
  updateBlock,
  updateGroup,
} from './editorModel'
import { exerciseName, modeOf, useEditor } from './editorContext'
import { ProgressionEditor } from './ProgressionEditor'
import { SetEditor } from './SetEditor'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </section>
  )
}

/** Move / duplicate / group / delete buttons shared by blocks and groups. */
function Toolbar({ id, kind, inGroup }: { id: string; kind: 'block' | 'group'; inGroup: boolean }) {
  const { items, setItems, select } = useEditor()
  const noun = kind === 'group' ? 'group' : 'block'
  return (
    <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label={`${noun} actions`}>
      <IconButton icon={<ArrowUp size={20} />} label="Move up" disabled={!canMove(items, id, -1)} onClick={() => setItems((it) => moveItem(it, id, -1))} />
      <IconButton icon={<ArrowDown size={20} />} label="Move down" disabled={!canMove(items, id, 1)} onClick={() => setItems((it) => moveItem(it, id, 1))} />
      <IconButton
        icon={<Copy size={20} />}
        label={`Duplicate ${noun}`}
        onClick={() => {
          const r = duplicateItem(items, id)
          setItems(() => r.items)
          select(r.newId)
        }}
      />
      {!inGroup && (
        <IconButton
          icon={<Link2 size={20} />}
          label="Group with next"
          disabled={!canGroupWithNext(items, id)}
          onClick={() => {
            const r = groupWithNext(items, id)
            setItems(() => r.items)
            select(r.groupId)
          }}
        />
      )}
      {inGroup && <IconButton icon={<Unlink size={20} />} label="Remove from group" onClick={() => setItems((it) => removeFromGroup(it, id))} />}
      {kind === 'group' && <IconButton icon={<Unlink size={20} />} label="Ungroup" onClick={() => setItems((it) => ungroup(it, id))} />}
      <span className="flex-1" />
      <IconButton
        icon={<Trash2 size={20} />}
        label={`Delete ${noun}`}
        variant="danger"
        onClick={() => {
          setItems((it) => removeItem(it, id))
          select(null)
        }}
      />
    </div>
  )
}

export function BlockEditor({ block, inGroup }: { block: Block; inGroup: boolean }) {
  const { exercises, setItems, setMax } = useEditor()
  const exercise = exercises[block.exerciseId]
  const mode = modeOf(block, exercises)
  const change = (next: Block) => setItems((it) => updateBlock(it, block.id, () => next))
  const patch = (changes: Partial<Block>) => setItems((it) => updateBlock(it, block.id, (b) => ({ ...b, ...changes })))

  return (
    <div className="flex flex-col gap-5" data-testid="block-editor">
      <Toolbar id={block.id} kind="block" inGroup={inGroup} />

      <Section title={`Sets · ${TRACKING_MODES.find((m) => m.id === mode)?.label ?? mode}`}>
        {mode === 'weighted' && (
          <Switch
            label="Compute weights from max (progression)"
            checked={block.progression !== null}
            onChange={(on) => change(toggleProgression(block, on, exercise))}
          />
        )}
        {mode === 'duration' && (
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-1 text-sm text-muted">
              <Zap size={16} /> Interval presets
            </p>
            <div className="flex flex-wrap gap-2">
              {INTERVAL_PRESETS.map((p) => (
                <Chip key={p.id} onClick={() => change(applyIntervalPreset(block, p.id))}>
                  <span title={p.description}>{p.name}</span>
                </Chip>
              ))}
            </div>
          </div>
        )}
        {mode === 'weighted' && block.progression ? (
          <ProgressionEditor block={block} exercise={exercise} onChange={change} onSetMax={(kg) => setMax(block.exerciseId, kg)} />
        ) : (
          <SetEditor block={block} mode={mode} onChange={change} />
        )}
      </Section>

      <Section title="Rest">
        <div className="grid grid-cols-2 gap-3">
          <DurationInput label="Between sets" value={block.restBetweenSetsSec} onChange={(s) => patch({ restBetweenSetsSec: s ?? 0 })} />
          <DurationInput label={inGroup ? 'After block (in round)' : 'After block'} value={block.restAfterSec} onChange={(s) => patch({ restAfterSec: s ?? 0 })} />
        </div>
        <Switch label="Active rest" checked={block.activeRest} onChange={(activeRest) => patch({ activeRest })} />
        {block.activeRest && (
          <Input label="Active rest intensity" placeholder="e.g. easy pedalling" value={block.restIntensity} onChange={(e) => patch({ restIntensity: e.target.value })} />
        )}
      </Section>

      <TextArea label="Block note" rows={2} placeholder="Cues, setup, equipment…" value={block.note} onChange={(e) => patch({ note: e.target.value })} />
    </div>
  )
}

export function GroupEditor({ group }: { group: Group }) {
  const { setItems, exercises } = useEditor()
  const patch = (changes: Partial<Group>) => setItems((it) => updateGroup(it, group.id, (g) => ({ ...g, ...changes })))
  const last = group.blocks[group.blocks.length - 1]
  return (
    <div className="flex flex-col gap-5" data-testid="group-editor">
      <Toolbar id={group.id} kind="group" inGroup={false} />
      <div className="flex flex-col gap-2">
        <Input label="Group name" value={group.name} onChange={(e) => patch({ name: e.target.value })} />
        <div className="flex gap-2">
          {['Superset', 'Circuit'].map((n) => (
            <Chip key={n} selected={group.name === n} onClick={() => patch({ name: n })}>
              {n}
            </Chip>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <NumberStepper label="Rounds" value={group.rounds} min={1} max={50} onChange={(rounds) => patch({ rounds })} />
        <DurationInput label="Rest between rounds" value={group.restBetweenRoundsSec} onChange={(s) => patch({ restBetweenRoundsSec: s ?? 0 })} />
      </div>
      <p className="text-sm text-muted">
        Each round runs {group.blocks.map((b) => exerciseName(b, exercises)).join(' → ') || 'its blocks'} in order.
        {last && ` After the last round: ${formatDuration(last.restAfterSec)} rest (the last block's "after block" rest).`}
      </p>
    </div>
  )
}
