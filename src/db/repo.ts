// Generic helpers for synced tables: uuid, timestamps, dirty flag, soft delete.
// Every write through these sets updatedAt=now and dirty=1. Every read
// filters out soft-deleted rows (deletedAt !== null).
import type { Table } from 'dexie'
import type { Row, RowData } from '../domain/types'
import { newId } from '../domain/workout'

export const nowIso = () => new Date().toISOString()

export const isAlive = <T extends Row>(row: T | undefined): row is T => row !== undefined && row.deletedAt === null

/** Insert a new row (id generated unless given). */
export async function insertRow<T extends Row>(table: Table<T, string>, data: RowData<T> & { id?: string }): Promise<T> {
  const now = nowIso()
  const row = { ...data, id: data.id ?? newId(), createdAt: now, updatedAt: now, deletedAt: null, dirty: 1 } as T
  await table.add(row)
  return row
}

/** Patch fields of an existing row. Throws if it does not exist. */
export async function updateRow<T extends Row>(table: Table<T, string>, id: string, changes: Partial<RowData<T>>): Promise<void> {
  // Dexie's UpdateSpec typing does not play well with generic T; the shape is checked by the signature above.
  const count = await table.update(id, { ...changes, updatedAt: nowIso(), dirty: 1 } as never)
  if (count === 0) throw new Error(`Row ${id} not found in ${table.name}`)
}

/** Replace a whole row (keeps createdAt, stamps updatedAt/dirty). */
export async function putRow<T extends Row>(table: Table<T, string>, row: T): Promise<T> {
  const saved = { ...row, updatedAt: nowIso(), dirty: 1 as const }
  await table.put(saved)
  return saved
}

/** Soft delete: sets deletedAt (row stays so the deletion can sync). */
export async function softDeleteRow<T extends Row>(table: Table<T, string>, id: string): Promise<void> {
  const now = nowIso()
  await table.update(id, { deletedAt: now, updatedAt: now, dirty: 1 } as never)
}

/** One live row, or undefined if missing / soft-deleted. */
export async function getRow<T extends Row>(table: Table<T, string>, id: string | undefined | null): Promise<T | undefined> {
  if (!id) return undefined
  const row = await table.get(id)
  return isAlive(row) ? row : undefined
}

/** All live rows of a table. */
export async function listRows<T extends Row>(table: Table<T, string>): Promise<T[]> {
  return table.filter((r) => r.deletedAt === null).toArray()
}

/** Live rows where an indexed field equals a value. */
export async function listRowsWhere<T extends Row>(table: Table<T, string>, index: string, value: string | number): Promise<T[]> {
  const rows = await table.where(index).equals(value).toArray()
  return rows.filter((r) => r.deletedAt === null)
}
