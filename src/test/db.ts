// Reset the (fake-indexeddb) database between tests.
import { db } from '../db/db'

export async function resetDb(): Promise<void> {
  db.close()
  await db.delete()
  await db.open()
}
