import clsx from 'clsx'
import { Camera, ChevronLeft, ChevronRight, ImagePlus, Loader2, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMediaUrl } from '@/db'
import { Button, IconButton, Modal } from '@/ui'

/** A media item to show: stored (id → local blob) or pending (blob in memory). */
export interface MediaItem {
  id: string
  kind: 'image' | 'video'
  blob?: Blob // pending item (not stored yet)
}

function useObjectUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) {
      setUrl(undefined)
      return
    }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

function useItemUrl(item: MediaItem): string | undefined {
  const stored = useMediaUrl(item.blob ? null : item.id)
  const pending = useObjectUrl(item.blob)
  return item.blob ? pending : stored
}

function MediaView({ item, className, onOpen }: { item: MediaItem; className?: string; onOpen?: () => void }) {
  const url = useItemUrl(item)
  const box = clsx('relative overflow-hidden rounded-xl border border-line bg-surface-2', className)
  if (!url)
    return (
      <div className={clsx(box, 'flex items-center justify-center text-sm text-muted')} aria-label="Media not available on this device">
        Not on this device
      </div>
    )
  if (item.kind === 'video')
    return (
      <div className={box}>
        <video src={url} controls playsInline preload="metadata" className="size-full bg-black object-contain" aria-label="Exercise video" />
      </div>
    )
  return onOpen ? (
    <button type="button" onClick={onOpen} className={box} aria-label="Open image">
      <img src={url} alt="Exercise" className="size-full object-cover" loading="lazy" />
    </button>
  ) : (
    <div className={box}>
      <img src={url} alt="Exercise" className="size-full object-cover" loading="lazy" />
    </div>
  )
}

function FullImage({ item }: { item: MediaItem }) {
  const url = useItemUrl(item)
  return url ? <img src={url} alt="Exercise" className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-xl object-contain" /> : null
}

/** Read-only gallery: grid of images/videos, tap an image to view it large. */
export function MediaGallery({ items }: { items: MediaItem[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const images = items.filter((i) => i.kind === 'image')
  const current = open === null ? null : images[open]
  if (items.length === 0) return null
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="media-gallery">
        {items.map((item) => (
          <MediaView
            key={item.id}
            item={item}
            className={item.kind === 'video' ? 'col-span-2 aspect-video sm:col-span-3' : 'aspect-square'}
            onOpen={() => setOpen(images.indexOf(item))}
          />
        ))}
      </div>
      <Modal open={current != null} onClose={() => setOpen(null)} title={images.length > 1 ? `Image ${open! + 1} of ${images.length}` : 'Image'} size="lg">
        {current && (
          <div className="flex flex-col gap-3">
            <FullImage item={current} />
            {images.length > 1 && (
              <div className="flex justify-between">
                <IconButton icon={<ChevronLeft size={22} />} label="Previous image" variant="secondary" onClick={() => setOpen((open! - 1 + images.length) % images.length)} />
                <IconButton icon={<ChevronRight size={22} />} label="Next image" variant="secondary" onClick={() => setOpen((open! + 1) % images.length)} />
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  )
}

export interface MediaEditorProps {
  items: MediaItem[]
  onAdd: (files: File[]) => Promise<void> | void
  onMove: (from: number, to: number) => void
  onDelete: (item: MediaItem) => void
  footnote?: ReactNode
}

/** Upload (file picker + camera), reorder and delete media. */
export function MediaEditor({ items, onAdd, onMove, onDelete, footnote }: MediaEditorProps) {
  const pickRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handle = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])].filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'))
    input.value = ''
    if (files.length === 0) return
    setBusy(true)
    setError(null)
    try {
      await onAdd(files)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the file.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {items.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Media">
          {items.map((item, i) => (
            <li key={item.id} className="flex flex-col gap-1" data-testid="media-item">
              <MediaView item={item} className="aspect-square" />
              <div className="flex items-center justify-between">
                <IconButton icon={<ChevronLeft size={20} />} label="Move earlier" variant="ghost" disabled={i === 0} onClick={() => onMove(i, i - 1)} />
                <IconButton icon={<Trash2 size={20} />} label="Delete media" variant="danger" onClick={() => onDelete(item)} />
                <IconButton
                  icon={<ChevronRight size={20} />}
                  label="Move later"
                  variant="ghost"
                  disabled={i === items.length - 1}
                  onClick={() => onMove(i, i + 1)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={busy ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} />} disabled={busy} onClick={() => pickRef.current?.click()}>
          Add photos / videos
        </Button>
        <Button variant="secondary" icon={<Camera size={18} />} disabled={busy} onClick={() => cameraRef.current?.click()}>
          Camera
        </Button>
      </div>
      <input
        ref={pickRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        data-testid="media-file-input"
        onChange={(e) => void handle(e.currentTarget)}
      />
      <input ref={cameraRef} type="file" accept="image/*,video/*" capture="environment" className="hidden" onChange={(e) => void handle(e.currentTarget)} />
      {error && <p className="text-sm text-danger">{error}</p>}
      {footnote && <p className="text-sm text-muted">{footnote}</p>}
    </div>
  )
}
