import { CalendarX2, Pencil, Plus, Repeat, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useLocation } from 'react-router'
import { useRules } from '@/db'
import { formatDateShort, todayKey } from '@/domain/format'
import type { ScheduleRule } from '@/domain/types'
import { Button, ConfirmDialog, EmptyState, Page } from '@/ui'
import { endRule, removeRule } from './planActions'
import { formatInterval, formatWeekdays, planRuleEnd, ruleState, type RuleState } from './planLogic'
import { RuleEditor } from './RuleEditor'
import { useWorkoutsById, workoutName } from './usePlanner'

const SECTIONS: { state: RuleState; title: string }[] = [
  { state: 'active', title: 'Active' },
  { state: 'upcoming', title: 'Upcoming' },
  { state: 'ended', title: 'Ended' },
]

/** /schedule — recurring rules: list, create, edit from today, end, delete. */
export default function SchedulePage() {
  const location = useLocation()
  const today = todayKey()
  const rules = useRules()
  const workouts = useWorkoutsById()
  const [editing, setEditing] = useState<{ rule: ScheduleRule | null } | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'end' | 'delete'; rule: ScheduleRule } | null>(null)

  const editingRule = editing?.rule ? (rules?.find((r) => r.id === editing.rule!.id) ?? editing.rule) : null

  return (
    <Page
      title="Schedule"
      subtitle="Recurring workouts"
      back={location.key === 'default' ? '/' : true}
      actions={
        <Button icon={<Plus size={20} />} onClick={() => setEditing({ rule: null })}>
          New
        </Button>
      }
    >
      {rules && rules.length === 0 && (
        <EmptyState
          icon={<Repeat size={40} />}
          title="No recurring workouts"
          message="Plan a workout on fixed weekdays, e.g. Strength A every Monday and Thursday."
          action={
            <Button icon={<Plus size={20} />} onClick={() => setEditing({ rule: null })}>
              New recurring workout
            </Button>
          }
        />
      )}
      <div className="flex flex-col gap-6">
        {SECTIONS.map(({ state, title }) => {
          const list = (rules ?? []).filter((r) => ruleState(r, today) === state)
          if (list.length === 0) return null
          return (
            <section key={state} aria-label={title} className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>
              {list.map((rule) => (
                <div key={rule.id} className="rounded-2xl border border-line bg-surface p-4" data-testid="rule">
                  <p className="text-lg font-semibold">{workoutName(workouts, rule.workoutId)}</p>
                  <p className="text-fg">
                    {formatWeekdays(rule.weekdays)} · {formatInterval(rule.intervalWeeks)}
                  </p>
                  <p className="text-sm text-muted">
                    From {formatDateShort(rule.startDate)} {rule.startDate.slice(0, 4)}
                    {rule.endDate ? ` until ${formatDateShort(rule.endDate)} ${rule.endDate.slice(0, 4)}` : ', no end date'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {state !== 'ended' && (
                      <Button variant="secondary" icon={<Pencil size={18} />} onClick={() => setEditing({ rule })}>
                        Edit
                      </Button>
                    )}
                    {state === 'active' && planRuleEnd(rule, today).kind === 'end' && (
                      <Button variant="secondary" icon={<CalendarX2 size={18} />} onClick={() => setConfirm({ kind: 'end', rule })}>
                        End
                      </Button>
                    )}
                    <Button variant="ghost" className="text-danger!" icon={<Trash2 size={18} />} onClick={() => setConfirm({ kind: 'delete', rule })}>
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
            </section>
          )
        })}
      </div>

      <RuleEditor open={!!editing} rule={editingRule} today={today} onClose={() => setEditing(null)} />

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === 'end' ? 'End this recurring workout?' : 'Delete this recurring workout?'}
        message={
          confirm?.kind === 'end'
            ? 'It stops from today. Past days keep what was planned.'
            : 'It disappears from every day, past days included. Sessions you did are kept.'
        }
        confirmLabel={confirm?.kind === 'end' ? 'End' : 'Delete'}
        danger={confirm?.kind === 'delete'}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm
          setConfirm(null)
          if (!c) return
          if (c.kind === 'end') await endRule(c.rule.id, today)
          else await removeRule(c.rule.id)
        }}
      />
    </Page>
  )
}
