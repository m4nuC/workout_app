import { beforeEach, describe, expect, it } from 'vitest'
import { addMedia, createExercise, listMedia } from '@/db'
import { resetDb } from '@/test/db'
import { prepareMediaBlob, saveMediaOrder } from './media'

beforeEach(resetDb)

describe('library media', () => {
  it('saves a new media order as sortOrder 0..n-1', async () => {
    const e = await createExercise({ name: 'Squat', mode: 'weighted' })
    const a = await addMedia(e.id, new Blob(['a'], { type: 'image/jpeg' }))
    const b = await addMedia(e.id, new Blob(['b'], { type: 'image/jpeg' }))
    const c = await addMedia(e.id, new Blob(['c'], { type: 'video/mp4' }))
    await saveMediaOrder(e.id, [c.id, a.id, b.id])
    const list = await listMedia(e.id)
    expect(list.map((m) => m.id)).toEqual([c.id, a.id, b.id])
    expect(list.map((m) => m.sortOrder)).toEqual([0, 1, 2])
    expect(list[0].kind).toBe('video')
  })

  it('keeps videos and GIFs unchanged', async () => {
    const video = new Blob(['v'], { type: 'video/mp4' })
    const gif = new Blob(['g'], { type: 'image/gif' })
    expect(await prepareMediaBlob(video)).toBe(video)
    expect(await prepareMediaBlob(gif)).toBe(gif)
  })
})
