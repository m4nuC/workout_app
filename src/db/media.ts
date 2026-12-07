import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Media, RowData } from '../domain/types'
import { newId } from '../domain/workout'
import { db } from './db'
import { getRow, insertRow, listRowsWhere, softDeleteRow, updateRow } from './repo'

export async function listMedia(exerciseId: string): Promise<Media[]> {
  return (await listRowsWhere(db.media, 'exerciseId', exerciseId)).sort((a, b) => a.sortOrder - b.sortOrder)
}

export function getMedia(id: string): Promise<Media | undefined> {
  return getRow(db.media, id)
}

/** Store a blob for an exercise: a Media row (synced) + the blob (local-only). */
export async function addMedia(exerciseId: string, blob: Blob): Promise<Media> {
  const id = newId()
  return db.transaction('rw', db.media, db.mediaBlobs, async () => {
    const existing = await listMedia(exerciseId)
    const media = await insertRow(db.media, {
      id,
      exerciseId,
      kind: blob.type.startsWith('video/') ? 'video' : 'image',
      mimeType: blob.type || 'application/octet-stream',
      sortOrder: existing.length === 0 ? 0 : Math.max(...existing.map((m) => m.sortOrder)) + 1,
      storagePath: null,
    })
    await db.mediaBlobs.put({ id, blob })
    return media
  })
}

export function updateMedia(id: string, changes: Partial<RowData<Media>>): Promise<void> {
  return updateRow(db.media, id, changes)
}

/** Soft-delete the row and drop the local blob. */
export async function deleteMedia(id: string): Promise<void> {
  await db.transaction('rw', db.media, db.mediaBlobs, async () => {
    await softDeleteRow(db.media, id)
    await db.mediaBlobs.delete(id)
  })
}

/** Local blob, or undefined (not downloaded yet / deleted). */
export async function getMediaBlob(id: string): Promise<Blob | undefined> {
  return (await db.mediaBlobs.get(id))?.blob
}

/** Store a blob for an existing media row (used by sync after download). */
export async function putMediaBlob(id: string, blob: Blob): Promise<void> {
  await db.mediaBlobs.put({ id, blob })
}

export function useMedia(exerciseId: string | null | undefined): Media[] | undefined {
  return useLiveQuery(() => (exerciseId ? listMedia(exerciseId) : []), [exerciseId])
}

// Optional fetcher for blobs that exist only remotely (registered by src/sync
// at startup: downloads from Storage into mediaBlobs, which the live query
// below then picks up). No-op when sync is disabled.
let missingBlobFetcher: ((id: string) => Promise<unknown>) | null = null

export function setMissingMediaBlobFetcher(fetcher: ((id: string) => Promise<unknown>) | null): void {
  missingBlobFetcher = fetcher
}

export function useMediaBlob(id: string | null | undefined): Blob | undefined {
  const blob = useLiveQuery(() => (id ? getMediaBlob(id) : undefined), [id])
  useEffect(() => {
    if (id && missingBlobFetcher) missingBlobFetcher(id).catch(() => undefined)
  }, [id])
  return blob
}

/** Object URL for a media blob (revoked on change/unmount); undefined until available. */
export function useMediaUrl(id: string | null | undefined): string | undefined {
  const blob = useMediaBlob(id)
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
