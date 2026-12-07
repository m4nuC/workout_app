// Browser-side media preparation: downscale photos before they are stored.
import { addMedia, listMedia, updateMedia } from '@/db'
import { fitWithin, sortOrderChanges } from './logic'

export const MAX_IMAGE_PX = 1600

/** Image types we re-encode (GIF/SVG are kept as-is to keep animation / vectors). */
const RESIZABLE = /^image\/(jpeg|png|webp|heic|heif|avif|bmp)$/i

/**
 * Downscale an image so its longest side is ≤ MAX_IMAGE_PX. PNG stays PNG
 * (transparency); everything else becomes JPEG. Videos, GIF/SVG, images that
 * are already small enough and images the browser cannot decode are returned
 * unchanged.
 */
export async function prepareMediaBlob(file: Blob): Promise<Blob> {
  if (!file.type.startsWith('image/') || !RESIZABLE.test(file.type)) return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return file // e.g. HEIC on a browser that cannot decode it
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_IMAGE_PX)
    if (width === bitmap.width && height === bitmap.height) return file
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85))
    return blob ?? file
  } finally {
    bitmap.close()
  }
}

/** Downscale and store files for an exercise, in order. */
export async function addMediaFiles(exerciseId: string, files: Blob[]): Promise<void> {
  for (const f of files) await addMedia(exerciseId, await prepareMediaBlob(f))
}

/** Persist a new order of an exercise's media. */
export async function saveMediaOrder(exerciseId: string, orderedIds: string[]): Promise<void> {
  const byId = new Map((await listMedia(exerciseId)).map((m) => [m.id, m]))
  const ordered = orderedIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))
  for (const c of sortOrderChanges(ordered)) await updateMedia(c.id, { sortOrder: c.sortOrder })
}
