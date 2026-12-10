import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { kv } from '../lib/kv'
import { MIGRATIONS } from './schema'

let SQL: Promise<SqlJsStatic> | null = null
const sqlJs = () => (SQL ??= initSqlJs({ locateFile: () => wasmUrl }))

export type Row = Record<string, SqlValue>

/** One firm's books: a SQLite database saved to device storage after each change. */
export class FirmDb {
  private saveTimer: number | undefined
  private depth = 0
  /** Runs after every open/restore (set by the accounts module: default ledgers, postings rebuild). */
  static afterOpen: ((d: FirmDb) => void) | null = null
  readonly firmId: string
  private db: Database
  constructor(firmId: string, db: Database) {
    this.firmId = firmId
    this.db = db
  }

  static async open(firmId: string): Promise<FirmDb> {
    const S = await sqlJs()
    const bytes = await kv.get<Uint8Array>(`db:${firmId}`)
    const fdb = new FirmDb(firmId, bytes ? new S.Database(bytes) : new S.Database())
    fdb.migrate()
    FirmDb.afterOpen?.(fdb)
    return fdb
  }

  static async fromBytes(firmId: string, bytes: Uint8Array): Promise<FirmDb> {
    const S = await sqlJs()
    const fdb = new FirmDb(firmId, new S.Database(bytes))
    fdb.migrate()
    FirmDb.afterOpen?.(fdb)
    await fdb.flush()
    return fdb
  }

  private migrate() {
    this.db.run('PRAGMA foreign_keys = ON')
    const v = Number(this.db.exec('PRAGMA user_version')[0]?.values[0][0] ?? 0)
    for (let i = v; i < MIGRATIONS.length; i++) {
      this.db.run('BEGIN')
      this.db.run(MIGRATIONS[i])
      this.db.run(`PRAGMA user_version = ${i + 1}`)
      this.db.run('COMMIT')
    }
    if (v < MIGRATIONS.length) this.scheduleSave()
  }

  all<T = Row>(sql: string, params: SqlValue[] = []): T[] {
    const st = this.db.prepare(sql)
    try {
      st.bind(params)
      const out: T[] = []
      while (st.step()) out.push(st.getAsObject() as T)
      return out
    } finally {
      st.free()
    }
  }

  get<T = Row>(sql: string, params: SqlValue[] = []): T | undefined {
    return this.all<T>(sql, params)[0]
  }

  run(sql: string, params: SqlValue[] = []): number {
    this.db.run(sql, params)
    this.scheduleSave()
    return Number(this.db.exec('SELECT last_insert_rowid()')[0].values[0][0])
  }

  /** Run several writes as one unit: all saved or none. */
  transaction<T>(fn: () => T): T {
    if (this.depth > 0) { this.depth++; try { return fn() } finally { this.depth-- } }
    this.depth = 1
    this.db.run('BEGIN')
    try {
      const r = fn()
      this.db.run('COMMIT')
      this.scheduleSave()
      return r
    } catch (e) {
      this.db.run('ROLLBACK')
      throw e
    } finally {
      this.depth = 0
    }
  }

  getSetting<T>(key: string, fallback: T): T {
    const r = this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])
    return r ? (JSON.parse(r.value) as T) : fallback
  }

  setSetting(key: string, value: unknown) {
    this.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)])
  }

  audit(action: string, entity: string, entityId: number | null, detail?: unknown) {
    this.db.run('INSERT INTO audit_log(action, entity, entity_id, detail) VALUES(?, ?, ?, ?)', [action, entity, entityId, detail ? JSON.stringify(detail) : null])
  }

  export(): Uint8Array {
    return this.db.export()
  }

  private scheduleSave() {
    window.clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => void this.flush(), 300)
  }

  async flush() {
    window.clearTimeout(this.saveTimer)
    await kv.set(`db:${this.firmId}`, this.db.export())
    this.db.run("PRAGMA foreign_keys = ON") // export() resets connection pragmas
  }

  close() {
    this.db.close()
  }
}
