// In-memory fake of the subset of supabase-js the sync engine uses, for unit
// tests. Emulates: PostgREST select/upsert/filters/order/limit, RLS
// (user_id = auth.uid()), the migration's trigger (synced_at stamping and
// skipping stale writes), Postgres timestamp formatting, and Storage
// (per-user folder policy).
import type { SupabaseClient } from '@supabase/supabase-js'

type Row = Record<string, unknown> & { id: string; user_id: string; updated_at: string; synced_at: string }
type Result<T> = { data: T; error: null } | { data: null; error: { message: string } }

const TIMESTAMP_COLUMNS = ['created_at', 'updated_at', 'deleted_at', 'started_at', 'ended_at', 'completed_at']

/** "2026-01-01T00:00:00.000Z" → "2026-01-01T00:00:00+00:00" (what Postgres returns). */
function pgTimestamp(v: unknown): unknown {
  if (typeof v !== 'string') return v
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return v
  const iso = d.toISOString() // ms precision
  const [main, frac] = iso.slice(0, -1).split('.')
  const f = frac.replace(/0+$/, '')
  return `${main}${f ? '.' + f : ''}+00:00`
}

export interface FakeServerOptions {
  /** Every write gets this synced_at (to test equal-timestamp pagination). */
  frozenSyncedAt?: string
}

export class FakeSupabaseServer {
  tables = new Map<string, Map<string, Row>>()
  objects = new Map<string, Blob>()
  users = new Map<string, { id: string; password: string }>()
  requests: { kind: string; table: string; count?: number }[] = []
  /** Called before an upsert is applied (tests use it to simulate concurrent local edits). */
  beforeUpsert: ((table: string, rows: Record<string, unknown>[]) => Promise<void> | void) | null = null
  /** Return an error message to make a row's upsert fail (bad data). */
  rejectRow: ((table: string, row: Record<string, unknown>) => string | null) | null = null
  private micros = 0

  constructor(private opts: FakeServerOptions = {}) {}

  table(name: string): Map<string, Row> {
    let t = this.tables.get(name)
    if (!t) this.tables.set(name, (t = new Map()))
    return t
  }

  rows(name: string, userId?: string): Row[] {
    return [...this.table(name).values()].filter((r) => !userId || r.user_id === userId)
  }

  nextSyncedAt(): string {
    if (this.opts.frozenSyncedAt) return this.opts.frozenSyncedAt
    this.micros += 1
    const base = Date.parse('2026-12-01T00:00:00.000Z') + Math.floor(this.micros / 1000)
    const iso = new Date(base).toISOString().slice(0, 19)
    const frac = String(((base % 1000) * 1000 + (this.micros % 1000)) % 1_000_000).padStart(6, '0')
    return `${iso}.${frac}+00:00`
  }

  /** A client signed in as `userId` (null = anon). */
  client(userId: string | null): SupabaseClient {
    return new FakeClient(this, userId) as unknown as SupabaseClient
  }
}

type AuthCallback = (event: string, session: FakeSession | null) => void
interface FakeSession {
  user: { id: string; email: string }
}

class FakeClient {
  private listeners = new Set<AuthCallback>()

  constructor(
    private server: FakeSupabaseServer,
    private userId: string | null,
  ) {}

  private session(): FakeSession | null {
    if (!this.userId) return null
    const email = [...this.server.users.entries()].find(([, u]) => u.id === this.userId)?.[0] ?? `${this.userId}@test`
    return { user: { id: this.userId, email } }
  }

  private emit(event: string) {
    for (const cb of this.listeners) cb(event, this.session())
  }

  get auth() {
    return {
      getSession: async () => ({ data: { session: this.session() }, error: null }),
      onAuthStateChange: (cb: AuthCallback) => {
        this.listeners.add(cb)
        queueMicrotask(() => cb('INITIAL_SESSION', this.session()))
        return { data: { subscription: { unsubscribe: () => this.listeners.delete(cb) } } }
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        const u = this.server.users.get(email)
        if (!u || u.password !== password) return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } }
        this.userId = u.id
        this.emit('SIGNED_IN')
        return { data: { session: this.session(), user: this.session()!.user }, error: null }
      },
      signUp: async ({ email, password }: { email: string; password: string }) => {
        if (this.server.users.has(email)) return { data: { session: null, user: null }, error: { message: 'User already registered' } }
        const id = crypto.randomUUID()
        this.server.users.set(email, { id, password })
        this.userId = id
        this.emit('SIGNED_IN')
        return { data: { session: this.session(), user: this.session()!.user }, error: null }
      },
      signOut: async () => {
        this.userId = null
        this.emit('SIGNED_OUT')
        return { error: null }
      },
    }
  }

  from(table: string) {
    return new FakeTable(this.server, this.userId, table)
  }

  get storage() {
    const server = this.server
    const uid = this.userId
    const allowed = (path: string) => !!uid && path.split('/')[0] === uid
    return {
      from: (bucket: string) => ({
        async upload(path: string, blob: Blob, opts?: { upsert?: boolean }) {
          if (!allowed(path)) return { data: null, error: { message: 'new row violates row-level security policy' } }
          const key = `${bucket}/${path}`
          if (server.objects.has(key) && !opts?.upsert) return { data: null, error: { message: 'The resource already exists' } }
          server.objects.set(key, blob)
          server.requests.push({ kind: 'upload', table: bucket })
          return { data: { path }, error: null }
        },
        async download(path: string) {
          const blob = allowed(path) ? server.objects.get(`${bucket}/${path}`) : undefined
          server.requests.push({ kind: 'download', table: bucket })
          return blob ? { data: blob, error: null } : { data: null, error: { message: 'Object not found' } }
        },
        async remove(paths: string[]) {
          for (const p of paths) if (allowed(p)) server.objects.delete(`${bucket}/${p}`)
          return { data: [], error: null }
        },
      }),
    }
  }
}

type Filter = (r: Row) => boolean

class FakeTable {
  constructor(
    private server: FakeSupabaseServer,
    private userId: string | null,
    private name: string,
  ) {}

  select(_cols = '*') {
    return new FakeQuery(this.server, this.userId, this.name)
  }

  upsert(rows: Record<string, unknown>[], _opts?: { onConflict?: string }) {
    const run = async (): Promise<Result<{ id: string }[]>> => {
      const { server, userId, name } = this
      server.requests.push({ kind: 'upsert', table: name, count: rows.length })
      if (server.beforeUpsert) await server.beforeUpsert(name, rows)
      if (!userId) return { data: null, error: { message: 'permission denied' } }
      for (const r of rows) {
        const uid: string = (r.user_id as string | undefined) ?? userId
        if (uid !== userId) return { data: null, error: { message: 'new row violates row-level security policy' } }
        const bad = server.rejectRow?.(name, r)
        if (bad) return { data: null, error: { message: bad } } // whole statement fails, like Postgres
      }
      const t = server.table(name)
      const written: { id: string }[] = []
      for (const r of rows) {
        const row = JSON.parse(JSON.stringify({ ...r, user_id: r.user_id ?? userId })) as Row
        for (const c of TIMESTAMP_COLUMNS) if (c in row) row[c] = pgTimestamp(row[c])
        const key = `${row.user_id}|${row.id}`
        const old = t.get(key)
        if (old) {
          if (Date.parse(row.updated_at) < Date.parse(old.updated_at)) continue // trigger: stale write skipped
          row.created_at = old.created_at
        }
        row.synced_at = server.nextSyncedAt()
        t.set(key, row)
        written.push({ id: row.id })
      }
      return { data: written, error: null }
    }
    return { select: (_cols = 'id') => ({ then: thenOf(run) }) }
  }
}

function thenOf<T>(run: () => Promise<T>) {
  return <R1 = T, R2 = never>(ok?: ((v: T) => R1 | PromiseLike<R1>) | null, ko?: ((e: unknown) => R2 | PromiseLike<R2>) | null) => run().then(ok, ko)
}

class FakeQuery {
  private filters: Filter[] = []
  private orders: { col: string; asc: boolean }[] = []
  private max = Infinity

  constructor(
    private server: FakeSupabaseServer,
    private userId: string | null,
    private name: string,
  ) {}

  eq(col: string, v: unknown) {
    this.filters.push((r) => r[col] === v)
    return this
  }
  gte(col: string, v: string) {
    this.filters.push((r) => Date.parse(String(r[col])) >= Date.parse(v) || String(r[col]) >= v)
    return this
  }
  in(col: string, vs: unknown[]) {
    this.filters.push((r) => vs.includes(r[col]))
    return this
  }
  /** Only the keyset expression the engine generates is supported. */
  or(expr: string) {
    const m = /^synced_at\.gt\."([^"]+)",and\(synced_at\.eq\."([^"]+)",id\.gt\."([^"]+)"\)$/.exec(expr)
    if (!m || m[1] !== m[2]) throw new Error(`FakeQuery.or: unsupported expression ${expr}`)
    const [, ts, , id] = m
    this.filters.push((r) => r.synced_at > ts || (r.synced_at === ts && r.id > id))
    return this
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, asc: opts?.ascending !== false })
    return this
  }
  limit(n: number) {
    this.max = n
    return this
  }

  then = thenOf(async (): Promise<Result<Row[]>> => {
    const { server, userId, name } = this
    server.requests.push({ kind: 'select', table: name })
    // RLS: only own rows (anon sees nothing).
    let rows = server.rows(name).filter((r) => r.user_id === userId)
    for (const f of this.filters) rows = rows.filter(f)
    rows.sort((a, b) => {
      for (const { col, asc } of this.orders) {
        const x = String(a[col])
        const y = String(b[col])
        if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1)
      }
      return 0
    })
    return { data: JSON.parse(JSON.stringify(rows.slice(0, this.max))) as Row[], error: null }
  })
}
