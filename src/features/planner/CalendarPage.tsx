import { CalendarRange, History } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useSessions } from '@/db'
import { todayKey } from '@/domain/format'
import { EmptyState, LinkButton, Page, Tabs } from '@/ui'
import { SessionList } from '../history/SessionList'
import { DaySheet } from './DaySheet'
import { MonthView } from './MonthView'
import { moveOccurrence } from './planActions'
import { isMonthKey, monthGrid, monthKeyOf } from './planLogic'
import { usePlanRange, useWorkoutsById } from './usePlanner'

type Tab = 'month' | 'sessions'

/**
 * /calendar — month view (planned / done / missed) with a day sheet, and the
 * full session history as a second tab. State lives in the URL:
 * ?month=YYYY-MM&day=YYYY-MM-DD&tab=sessions
 */
export default function CalendarPage() {
  const [params, setParams] = useSearchParams()
  const today = todayKey()
  const tab: Tab = params.get('tab') === 'sessions' ? 'sessions' : 'month'
  const monthParam = params.get('month')
  const month = isMonthKey(monthParam) ? monthParam : monthKeyOf(today)
  const day = params.get('day')
  const selected = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  const weeks = monthGrid(month)
  const from = weeks[0][0]
  const to = weeks[weeks.length - 1][6]
  const rangeFrom = selected && selected < from ? selected : from
  const rangeTo = selected && selected > to ? selected : to
  const plan = usePlanRange(rangeFrom, rangeTo, today)
  const workouts = useWorkoutsById()
  const sessions = useSessions()

  return (
    <Page
      title="Calendar"
      wide
      actions={
        <LinkButton to="/schedule" variant="ghost" icon={<CalendarRange size={20} />}>
          Schedule
        </LinkButton>
      }
    >
      <div className="flex flex-col gap-4">
        <Tabs<Tab>
          tabs={[
            { value: 'month', label: 'Month' },
            { value: 'sessions', label: 'Sessions' },
          ]}
          value={tab}
          onChange={(v) => update({ tab: v === 'month' ? null : v, day: null })}
        />

        {tab === 'month' ? (
          <MonthView
            month={month}
            today={today}
            plan={plan}
            workouts={workouts}
            onMonthChange={(m) => update({ month: m === monthKeyOf(today) ? null : m })}
            onSelectDay={(d) => update({ day: d })}
            onMove={(occ, d) => void moveOccurrence(occ, d)}
          />
        ) : sessions && sessions.length === 0 ? (
          <EmptyState icon={<History size={40} />} title="No sessions yet" message="Finished workouts show up here." />
        ) : (
          <SessionList sessions={sessions ?? []} groupByMonth />
        )}
      </div>

      {tab === 'month' && (
        <DaySheet
          date={selected}
          today={today}
          info={selected ? plan?.days[selected] : undefined}
          skipped={selected ? (plan?.skipped ?? []).filter((s) => s.date === selected) : []}
          workouts={workouts}
          onClose={() => update({ day: null })}
        />
      )}
    </Page>
  )
}
