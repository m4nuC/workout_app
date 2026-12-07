import { ExternalLink } from 'lucide-react'
import { useExercise, useMedia, useMediaUrl } from '@/db'
import type { Media } from '@/domain'
import { Sheet } from '@/ui'

function MediaItem({ media }: { media: Media }) {
  const url = useMediaUrl(media.id)
  if (!url) return <div className="flex aspect-video items-center justify-center rounded-xl bg-surface-2 text-sm text-muted">Not downloaded</div>
  return media.kind === 'video' ? (
    <video src={url} controls playsInline className="w-full rounded-xl bg-black" />
  ) : (
    <img src={url} alt="" className="w-full rounded-xl object-contain" />
  )
}

/** Description, media and video link of an exercise (tap on the exercise name). */
export function ExerciseSheet({ exerciseId, open, onClose }: { exerciseId: string; open: boolean; onClose: () => void }) {
  const exercise = useExercise(open ? exerciseId : null)
  const media = useMedia(open ? exerciseId : null)
  return (
    <Sheet open={open} onClose={onClose} title={exercise?.name ?? 'Exercise'}>
      <div className="flex flex-col gap-4">
        {exercise?.description ? <p className="whitespace-pre-wrap text-lg">{exercise.description}</p> : <p className="text-muted">No description.</p>}
        {exercise?.videoUrl && (
          <a href={exercise.videoUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-accent">
            <ExternalLink size={18} /> Watch video
          </a>
        )}
        {media?.map((m) => <MediaItem key={m.id} media={m} />)}
        {exercise && exercise.tags.length > 0 && <p className="text-sm text-muted">{exercise.tags.join(' · ')}</p>}
      </div>
    </Sheet>
  )
}
