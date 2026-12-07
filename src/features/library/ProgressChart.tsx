import { format } from 'date-fns'
import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatDistance, fromDateKey } from '@/domain/format'
import { SERIES_KEYS, seriesFor } from '@/domain/records'
import type { SetLog, TrackingMode } from '@/domain/types'
import { Chip, Tabs } from '@/ui'
import { formatMetric, standardDistances } from './logic'

// Theme colours (src/index.css) as literals: SVG attributes need concrete values.
const ACCENT = '#b6f23a'
const LINE = '#313b48'
const MUTED = '#a3adb9'
const BG = '#0b0d10'

interface ChartRow {
  i: number
  date: string
  value: number
  grade?: string
}

const shortDate = (key: string) => format(fromDateKey(key), 'd MMM')

/** Line chart of the key metric per session (SPEC §7), metric selectable per mode. */
export function ProgressChart({ mode, logs }: { mode: TrackingMode; logs: SetLog[] }) {
  // distance mode: one chart per standard distance (time for that distance)
  const distances = useMemo(() => (mode === 'distance' ? standardDistances(logs) : []), [mode, logs])
  const [distance, setDistance] = useState<number | null>(null)
  const activeDistance = distance != null && distances.includes(distance) ? distance : (distances[0] ?? null)

  const points = useMemo(() => {
    const source = mode === 'distance' && activeDistance != null ? logs.filter((l) => l.actual.distanceM === activeDistance) : logs
    return seriesFor(mode, source)
  }, [mode, logs, activeDistance])

  const keys = SERIES_KEYS[mode].filter((k) => (mode !== 'distance' || k.key === 'timeSec') && points.some((p) => p.values[k.key] != null))
  const [metric, setMetric] = useState<string | null>(null)
  const active = keys.find((k) => k.key === metric) ?? keys[0]

  if (!active) return <p className="text-muted">No results to chart yet.</p>

  const rows: ChartRow[] = points
    .filter((p) => p.values[active.key] != null)
    .map((p, i) => ({ i, date: p.date, value: p.values[active.key], grade: p.grade }))
  const grades = new Map(rows.filter((r) => r.grade).map((r) => [r.value, r.grade!]))
  const fmt = (v: number) => formatMetric(v, active.unit, grades)
  const tick = (v: number) => (active.unit === 'kg' || active.unit === 'reps' || active.unit === 'W' ? String(Math.round(v * 10) / 10) : fmt(v))
  const latest = rows[rows.length - 1]

  return (
    <div className="flex flex-col gap-3">
      {mode === 'distance' && distances.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Distance">
          {distances.map((d) => (
            <Chip key={d} selected={d === activeDistance} onClick={() => setDistance(d)}>
              {formatDistance(d)}
            </Chip>
          ))}
        </div>
      )}
      {keys.length > 1 && <Tabs tabs={keys.map((k) => ({ value: k.key, label: k.label }))} value={active.key} onChange={setMetric} />}
      <div
        className="h-56 w-full"
        role="img"
        aria-label={`${active.label}${mode === 'distance' && activeDistance ? ` for ${formatDistance(activeDistance)}` : ''} over ${rows.length} sessions, latest ${fmt(latest.value)}`}
        data-testid="progress-chart"
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={LINE} strokeDasharray="0" vertical={false} />
            <XAxis
              dataKey="i"
              type="number"
              domain={rows.length === 1 ? [-1, 1] : [0, rows.length - 1]}
              ticks={rows.length === 1 ? [0] : undefined}
              allowDecimals={false}
              tickFormatter={(i: number) => (rows[i] ? shortDate(rows[i].date) : '')}
              stroke={MUTED}
              tick={{ fill: MUTED, fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: LINE }}
              minTickGap={16}
            />
            <YAxis
              dataKey="value"
              domain={['auto', 'auto']}
              ticks={active.unit === 'grade' ? [...grades.keys()].sort((a, b) => a - b) : undefined}
              tickFormatter={tick}
              allowDecimals={active.unit === 'kg' || active.unit === 'm'}
              stroke={MUTED}
              tick={{ fill: MUTED, fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={52}
            />
            <Tooltip
              cursor={{ stroke: MUTED, strokeWidth: 1 }}
              content={({ active: on, payload }) => {
                const row = on && payload?.[0] ? (payload[0].payload as ChartRow) : null
                if (!row) return null
                return (
                  <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">
                    <p className="text-muted">{shortDate(row.date)}</p>
                    <p className="font-semibold text-fg">{fmt(row.value)}</p>
                  </div>
                )
              }}
            />
            <Line
              type="monotone"
              dataKey="value"
              stroke={ACCENT}
              strokeWidth={2}
              dot={{ r: 4, fill: ACCENT, stroke: BG, strokeWidth: 2 }}
              activeDot={{ r: 6, fill: ACCENT, stroke: BG, strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
