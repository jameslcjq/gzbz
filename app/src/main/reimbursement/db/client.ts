import { closeDatabaseSync, getDatabaseSync } from '../../db/connection'

export function getDb() {
  return getDatabaseSync()
}

export function closeDb() {
  closeDatabaseSync()
}

export function runInTransaction<T>(fn: () => T): T {
  const database = getDb()
  const transaction = database.transaction(fn)
  return transaction()
}
