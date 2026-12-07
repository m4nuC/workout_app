// Local-only key/value settings (not synced).
import { useLiveQuery } from 'dexie-react-hooks'
import { DEFAULT_CATEGORIES } from '../domain/types'
import { db } from './db'

/** Known keys and their value types. Other string keys are allowed (unknown). */
export interface KvValues {
  soundEnabled: boolean
  categories: string[]
  seededAt: string
  [key: string]: unknown
}

export async function getKv<K extends keyof KvValues & string>(key: K): Promise<KvValues[K] | undefined> {
  return (await db.kv.get(key))?.value as KvValues[K] | undefined
}

export async function setKv<K extends keyof KvValues & string>(key: K, value: KvValues[K]): Promise<void> {
  await db.kv.put({ key, value })
}

export async function deleteKv(key: string): Promise<void> {
  await db.kv.delete(key)
}

/** Live value with a fallback (returned while loading and when unset). */
export function useKv<K extends keyof KvValues & string>(key: K, fallback: KvValues[K]): KvValues[K] {
  return useLiveQuery(async () => (await getKv(key)) ?? fallback, [key], fallback)
}

export async function getCategories(): Promise<string[]> {
  return (await getKv('categories')) ?? DEFAULT_CATEGORIES
}

export function useCategories(): string[] {
  return useKv('categories', DEFAULT_CATEGORIES)
}
