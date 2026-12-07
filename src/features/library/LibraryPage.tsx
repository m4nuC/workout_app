import { useLiveQuery } from 'dexie-react-hooks'
import { Dumbbell, Plus, Search, Tag, X } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { db, listRows, useCategories, useExercises, useMediaUrl } from '@/db'
import type { Exercise, Media } from '@/domain/types'
import { Chip, EmptyState, IconButton, Input, LinkButton, Page } from '@/ui'
import { allTags, categoryOptions, filterExercises, modeLabel } from './logic'
import { ModeIcon } from './ModeIcon'

/** First image of every exercise (by sortOrder), keyed by exerciseId. */
function useCoverImages(): Map<string, Media> {
  const media = useLiveQuery(() => listRows(db.media), [])
  return useMemo(() => {
    const map = new Map<string, Media>()
    for (const m of media ?? []) {
      if (m.kind !== 'image') continue
      const cur = map.get(m.exerciseId)
      if (!cur || m.sortOrder < cur.sortOrder) map.set(m.exerciseId, m)
    }
    return map
  }, [media])
}

function Thumb({ exercise, cover }: { exercise: Exercise; cover?: Media }) {
  const url = useMediaUrl(cover?.id)
  return (
    <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-2 text-muted">
      {url ? <img src={url} alt="" className="size-full object-cover" /> : <ModeIcon mode={exercise.mode} size={24} />}
    </div>
  )
}

export default function LibraryPage() {
  const exercises = useExercises()
  const configured = useCategories()
  const covers = useCoverImages()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const category = params.get('cat')
  const tag = params.get('tag')

  const setParam = (key: string, value: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const list = exercises ?? []
  const categories = categoryOptions(configured, list.map((e) => e.category)).filter((c) => list.some((e) => e.category === c))
  const tags = allTags(list)
  const shown = filterExercises(list, { query, category, tag })
  const filtering = Boolean(query || category || tag)

  return (
    <Page
      title="Library"
      subtitle={exercises ? `${list.length} exercise${list.length === 1 ? '' : 's'}` : undefined}
      actions={
        <LinkButton to="/library/new/edit" icon={<Plus size={20} />} size="md">
          New
        </LinkButton>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Input
            type="search"
            aria-label="Search exercises"
            placeholder="Search name, tag, category"
            value={query}
            onChange={(e) => setParam('q', e.target.value)}
            className="pl-10 pr-12"
          />
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          {query && (
            <IconButton icon={<X size={18} />} label="Clear search" className="absolute right-0 top-0" onClick={() => setParam('q', null)} />
          )}
        </div>

        {categories.length > 1 && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Category filter">
            <Chip selected={!category} onClick={() => setParam('cat', null)}>
              All
            </Chip>
            {categories.map((c) => (
              <Chip key={c} selected={category === c} onClick={() => setParam('cat', category === c ? null : c)}>
                {c}
              </Chip>
            ))}
          </div>
        )}
        {tags.length > 0 && (
          <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Tag filter">
            <Tag size={16} className="shrink-0 text-muted" aria-hidden />
            {tags.map((t) => (
              <Chip key={t} selected={tag === t} onClick={() => setParam('tag', tag === t ? null : t)} className="min-h-8 text-xs">
                {t}
              </Chip>
            ))}
          </div>
        )}

        {exercises && shown.length === 0 ? (
          filtering ? (
            <EmptyState
              title="No exercise matches"
              message="Try another search or clear the filters."
              action={
                <button type="button" className="font-semibold text-accent" onClick={() => setParams({}, { replace: true })}>
                  Clear filters
                </button>
              }
            />
          ) : (
            <EmptyState
              icon={<Dumbbell size={40} />}
              title="No exercises yet"
              message="Add the exercises you train to plan workouts with them."
              action={
                <LinkButton to="/library/new/edit" icon={<Plus size={20} />}>
                  New exercise
                </LinkButton>
              }
            />
          )
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Exercises">
            {shown.map((e) => (
              <li key={e.id}>
                <Link
                  to={`/library/${e.id}`}
                  className="flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-surface p-2 pr-3 transition hover:border-muted/60 active:bg-surface-2"
                >
                  <Thumb exercise={e} cover={covers.get(e.id)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{e.name}</p>
                    <p className="flex items-center gap-1 truncate text-sm text-muted">
                      <span>{e.category}</span>
                      <span aria-hidden>·</span>
                      <span>{modeLabel(e.mode)}</span>
                    </p>
                    {e.tags.length > 0 && <p className="truncate text-xs text-muted/80">{e.tags.join(', ')}</p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Page>
  )
}
