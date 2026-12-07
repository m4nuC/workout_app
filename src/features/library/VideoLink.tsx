import { ExternalLink } from 'lucide-react'
import { youTubeEmbedUrl } from './logic'

/** Embedded YouTube player, or an "open video" link for other sites. */
export function VideoLink({ url, title }: { url: string | null; title: string }) {
  if (!url) return null
  const embed = youTubeEmbedUrl(url)
  if (embed)
    return (
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-line bg-black">
        <iframe
          src={embed}
          title={`${title} video`}
          className="size-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
        />
      </div>
    )
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-line bg-surface-2 px-4 font-semibold"
    >
      <ExternalLink size={18} className="shrink-0" />
      <span className="truncate">Open video</span>
    </a>
  )
}
