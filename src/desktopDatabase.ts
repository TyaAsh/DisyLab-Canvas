import { decodeNativeValue, encodeNativeValue, nativeInvoke } from './desktopNative'

export const NATIVE_BUCKETS = ['projects', 'assets', 'workspace-projects', 'canvases', 'workspace-data', 'agent-sessions', 'history-media', 'import-backups']
type Write = { store: string; op: 'put' | 'delete' | 'clear'; key?: string; value?: unknown }
type NativeBackend = { get: (store: string, key: string) => Promise<unknown>; list: (store: string) => Promise<unknown[]>; batch: (operations: Write[]) => Promise<unknown>; encode: (value: unknown) => Promise<unknown>; decode: (value: unknown, metadataOnly: boolean) => Promise<unknown> }
const backend: NativeBackend = {
  get: (store, key) => nativeInvoke('native_db_get', { store, key }),
  list: store => nativeInvoke('native_db_list', { store }),
  batch: operations => nativeInvoke('native_db_batch', { operations }), encode: encodeNativeValue, decode: decodeNativeValue,
}
type RequestLike = { result: unknown; error: unknown; onsuccess: ((event: unknown) => void) | null; onerror: ((event: unknown) => void) | null }
function request(): RequestLike { return { result: undefined, error: null, onsuccess: null, onerror: null } }
function matches(value: unknown, query: unknown) {
  if (query === undefined || query === null) return true
  if (typeof query === 'object' && query && 'includes' in query && typeof query.includes === 'function') return query.includes(value)
  return value === query
}

/** Serialize metadata transactions and commit their write set atomically in SQLite. */
export function createDesktopDatabase(storage: NativeBackend = backend) {
  let tail: Promise<unknown> = Promise.resolve()
  class Transaction {
    oncomplete: ((event: unknown) => void) | null = null
    onerror: ((event: unknown) => void) | null = null
    onabort: ((event: unknown) => void) | null = null
    error: unknown = null
    private jobs: Array<() => Promise<void>> = []
    private writes: Write[] = []
    private ended = false
    private aborted = false
    private overlay = new Map<string, Map<string, unknown>>()
    private cleared = new Set<string>()
    readonly metadataOnly: boolean
    readonly objectStoreNames: string[] & { contains: (name: string) => boolean }
    constructor(private stores: string[], readonly mode: string) {
      this.objectStoreNames = Object.assign([...stores], { contains: (name: string) => stores.includes(name) })
      this.metadataOnly = NATIVE_BUCKETS.every(bucket => stores.includes(bucket))
      const start = tail.catch(() => undefined).then(() => this.run())
      tail = start.catch(() => undefined)
    }
    objectStore(name: string) {
      if (!this.stores.includes(name)) throw new Error('事务不包含此数据分类')
      return new Store(this, name)
    }
    abort() { this.aborted = true; this.error = new Error('本机事务已取消') }
    enqueue(job: () => Promise<unknown>, target = request()) {
      if (this.ended) throw new Error('本机事务已结束')
      this.jobs.push(async () => {
        try { target.result = await job(); target.onsuccess?.({ target }) }
        catch (error) { target.error = error; target.onerror?.({ target }); throw error }
      })
      return target
    }
    put(store: string, value: unknown, supplied?: unknown) {
      if (this.mode !== 'readwrite') throw new Error('只读事务不能修改记录')
      const id = supplied ?? (value as { id?: unknown })?.id
      if (typeof id !== 'string' && typeof id !== 'number') throw new Error('记录缺少编号')
      const key = String(id)
      return this.enqueue(async () => { const encoded = await storage.encode(value); this.writes.push({ store, op: 'put', key, value: encoded }); this.over(store).set(key, encoded); return id })
    }
    remove(store: string, key?: unknown) {
      if (this.mode !== 'readwrite') throw new Error('只读事务不能修改记录')
      return this.enqueue(async () => {
        this.writes.push({ store, op: key === undefined ? 'clear' : 'delete', ...(key === undefined ? {} : { key: String(key) }) })
        if (key === undefined) { this.cleared.add(store); this.overlay.set(store, new Map()) } else this.over(store).set(String(key), null)
      })
    }
    private over(store: string) { if (!this.overlay.has(store)) this.overlay.set(store, new Map()); return this.overlay.get(store)! }
    async get(store: string, key: string) {
      const values = this.over(store)
      const value = values.has(key) ? values.get(key) : this.cleared.has(store) ? undefined : await storage.get(store, key)
      return value == null ? undefined : storage.decode(value, this.metadataOnly)
    }
    async list(store: string, index?: string, query?: unknown, count?: number) {
      const rows = this.cleared.has(store) ? [] : await storage.list(store)
      const map = new Map(rows.map(value => [String((value as { id: unknown }).id), value]))
      this.over(store).forEach((value, key) => { if (value == null) map.delete(key); else map.set(key, value) })
      const selected = [...map].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value).filter(value => matches((value as Record<string, unknown>)[index ?? 'id'], query)).slice(0, count)
      return Promise.all(selected.map(value => storage.decode(value, this.metadataOnly)))
    }
    cursor(store: string, index?: string, query?: unknown, keysOnly = false) {
      const target = request()
      this.enqueue(async () => {
        const rows = await this.list(store, index, query)
        let offset = 0
        const next = () => this.enqueue(async () => {
          if (offset >= rows.length) return null
          const value = rows[offset++] as Record<string, unknown>, primaryKey = String(value.id)
          return { key: value[index ?? 'id'], primaryKey, ...(keysOnly ? {} : { value }), continue: next, delete: () => this.remove(store, primaryKey), update: (updated: unknown) => this.put(store, updated, primaryKey) }
        }, target)
        next()
      })
      return target
    }
    private async run() {
      try {
        while (!this.aborted) {
          while (this.jobs.length && !this.aborted) await this.jobs.shift()!()
          // IDB users can enqueue writes in promise continuations after reads.
          await new Promise(resolve => setTimeout(resolve, 0))
          if (!this.jobs.length) break
        }
        if (this.aborted) throw this.error
        if (this.writes.length) await storage.batch(this.writes)
        this.ended = true; this.oncomplete?.({ target: this })
      } catch (error) { this.error = error; this.ended = true; this.onerror?.({ target: this }); this.onabort?.({ target: this }) }
    }
  }
  class Store {
    readonly keyPath = 'id'
    constructor(private tx: Transaction, private name: string, private indexName?: string) {}
    get(key: unknown) { return this.tx.enqueue(() => this.tx.get(this.name, String(key))) }
    getAll(query?: unknown, count?: number) { return this.tx.enqueue(() => this.tx.list(this.name, this.indexName, query, count)) }
    count(query?: unknown) { return this.tx.enqueue(async () => (await this.tx.list(this.name, this.indexName, query)).length) }
    put(value: unknown, key?: unknown) { return this.tx.put(this.name, value, key) }
    delete(key: unknown) { return this.tx.remove(this.name, key) }
    clear() { return this.tx.remove(this.name) }
    index(name: string) { if (!['projectId', 'canvasId'].includes(name)) throw new Error('不支持此本机索引'); return new Store(this.tx, this.name, name) }
    openCursor(query?: unknown) { return this.tx.cursor(this.name, this.indexName, query) }
    openKeyCursor(query?: unknown) { return this.tx.cursor(this.name, this.indexName, query, true) }
  }
  return { objectStoreNames: Object.assign([...NATIVE_BUCKETS], { contains: (name: string) => NATIVE_BUCKETS.includes(name) }), close() {}, transaction(names: string | string[], mode = 'readonly') { return new Transaction(Array.isArray(names) ? names : [names], mode) } } as unknown as IDBDatabase
}
let database: IDBDatabase | undefined
export function desktopDatabase() { return database ??= createDesktopDatabase() }
let migration: Promise<void> | undefined
export async function openDesktopDatabase(openLegacy: () => Promise<IDBDatabase>) {
  migration ??= (async () => {
    const migrated = await nativeInvoke<unknown>('native_db_get', { store: '__meta', key: 'indexeddb-migrated-v1' })
    if (migrated) return
    const legacy = await openLegacy()
    let copied = 0
    try {
      for (const store of NATIVE_BUCKETS) {
        if (!legacy.objectStoreNames.contains(store)) continue
        let after: IDBValidKey | undefined
        while (true) {
          const rows = await new Promise<Record<string, unknown>[]>((resolve, reject) => {
            const request = legacy.transaction(store, 'readonly').objectStore(store).getAll(after === undefined ? undefined : IDBKeyRange.lowerBound(after, true), store === 'history-media' ? 1 : 32)
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          })
          if (!rows.length) break
          const operations: Write[] = []
          for (const value of rows) {
            const key = String(value.id)
            if (!await storageExists(store, key)) operations.push({ store, op: 'put', key, value: await encodeNativeValue(value) })
            after = value.id as IDBValidKey
          }
          if (operations.length) await nativeInvoke('native_db_batch', { operations })
          copied += operations.length
          window.dispatchEvent(new CustomEvent('disylab-native-migration', { detail: { store, copied, done: false } }))
        }
      }
      await nativeInvoke('native_db_batch', { operations: [{ store: '__meta', op: 'put', key: 'indexeddb-migrated-v1', value: { id: 'indexeddb-migrated-v1', completedAt: new Date().toISOString() } }] })
      window.dispatchEvent(new CustomEvent('disylab-native-migration', { detail: { copied, done: true } }))
    } finally { legacy.close() }
  })().catch(error => { migration = undefined; throw error })
  await migration
  return desktopDatabase()
}
function storageExists(store: string, key: string) { return nativeInvoke<unknown>('native_db_get', { store, key }) }
