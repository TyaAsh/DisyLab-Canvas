import { providerFetch, withProviderDeadline } from './providerTransport'

export type HfsyAccountLog = { id: string; time: number; model: string; kind: 'charge' | 'refund' | 'error' | 'other'; amount: number | null; promptTokens: number; completionTokens: number; seconds: number | null; requestId: string; taskId: string; message: string }
export type HfsyAccountSnapshot = { currency: 'CNY' | 'USD'; rate: number; available: number | null; spent: number | null; granted: number | null; keyAvailable: number | null; keySpent: number | null; keyUnlimited: boolean; expiresAt: number | null; logs: HfsyAccountLog[]; logsAvailable?: boolean; stale?: boolean; retryAt?: number; warnings: string[]; updatedAt: string }
type Row = Record<string, unknown>
const row = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const number = (value: unknown): number | null => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') && Number.isFinite(Number(value)) ? Number(value) : null
export const safeAccountMessage = (value: unknown) => String(value ?? '').replace(/sk-[\w-]{6,}/gi, '[密钥已隐藏]').replace(/Bearer\s+\S+/gi, 'Bearer [隐藏]').replace(/https?:\/\/[^\s"<>]+/gi, '[链接已隐藏]').slice(0, 240)

export class HfsyAccountError extends Error {
  constructor(message: string, public status?: number, public retryAfterMs = 0) { super(message); this.name = 'HfsyAccountError' }
}
const pendingAccountReads = new Map<string, Promise<unknown>>()
export const HFSY_ACCOUNT_REFRESH_INTERVAL_MS = 5 * 60_000
const MANUAL_REFRESH_GAP_MS = 30_000
const LAST_SUCCESS_MAX_AGE_MS = 24 * 60 * 60_000
const ACCOUNT_PATHS = {
  fund: '/hfsy/__root__/api/usage/token/fund', status: '/hfsy/__root__/api/status',
  key: '/hfsy/__root__/api/usage/token/', usage: '/hfsy/__root__/dashboard/billing/usage', logs: '/hfsy/__root__/api/log/token',
}
const cachedAccountReads = new Map<string, { payload: unknown; fetchedAt: number; expiresAt: number }>()
const accountReadFailures = new Map<string, { error: HfsyAccountError; until: number }>()
const restoredAccounts = new Map<string, Promise<void>>()
const sessionScopes = new Map<string, string>()
const accountVersions = new Map<string, number>()
let cacheGeneration = 0
const accountReadKey = (apiKey: string, path: string) => `${apiKey}\n${path}`
const lastSuccess = (apiKey: string, path: string) => {
  const cached = cachedAccountReads.get(accountReadKey(apiKey, path))
  return cached && cached.fetchedAt >= Date.now() - LAST_SUCCESS_MAX_AGE_MS ? cached : undefined
}

function accountSessionStorage() {
  try { return typeof window === 'undefined' ? undefined : window.sessionStorage } catch { return undefined }
}

// Persist only the fields this screen uses. Never store raw upstream account records or tokens.
function cacheProjection(path: string, payload: unknown): unknown {
  const source = row(payload), data = row(source.data)
  if (path === ACCOUNT_PATHS.fund) return number(data.balance) === null ? undefined : { data: { balance: number(data.balance) } }
  if (path === ACCOUNT_PATHS.status) return { data: { quota_per_unit: number(data.quota_per_unit), usd_exchange_rate: number(data.usd_exchange_rate), price: number(data.price) } }
  if (path === ACCOUNT_PATHS.key) return { data: { total_used: number(data.total_used), total_available: number(data.total_available), unlimited_quota: data.unlimited_quota === true, expires_at: number(data.expires_at) } }
  if (path === ACCOUNT_PATHS.usage) return { total_usage: number(source.total_usage) }
  if (path === ACCOUNT_PATHS.logs) {
    const entries = Array.isArray(source.data) ? source.data : Array.isArray(data.items) ? data.items : []
    return { data: entries.slice(0, 200).map(value => {
      const item = row(value)
      return { id: String(item.id ?? '').slice(0, 160), created_at: number(item.created_at), model_name: String(item.model_name ?? '').slice(0, 160), type: number(item.type), quota: number(item.quota), prompt_tokens: number(item.prompt_tokens), completion_tokens: number(item.completion_tokens), use_time: number(item.use_time), request_id: String(item.request_id ?? '').slice(0, 160), task_id: String(item.task_id ?? '').slice(0, 160) }
    }) }
  }
}

function persistAccount(apiKey: string) {
  const storage = accountSessionStorage(), scope = sessionScopes.get(apiKey)
  if (!storage || !scope) return
  try {
    const reads = Object.fromEntries(Object.values(ACCOUNT_PATHS).flatMap(path => {
      const cached = lastSuccess(apiKey, path)
      return cached ? [[path, { ...cached, payload: cacheProjection(path, cached.payload) }]] : []
    }))
    const failures = Object.fromEntries(Object.values(ACCOUNT_PATHS).flatMap(path => {
      const failed = accountReadFailures.get(accountReadKey(apiKey, path))
      return failed && failed.until > Date.now() ? [[path, { status: failed.error.status, until: failed.until }]] : []
    }))
    storage.setItem(scope, JSON.stringify({ version: 1, reads, failures }))
  } catch { /* Storage failures must not prevent account queries. */ }
}

async function restoreAccount(apiKey: string) {
  const storage = accountSessionStorage()
  if (!storage || !globalThis.crypto?.subtle) return
  let pending = restoredAccounts.get(apiKey)
  if (!pending) {
    const generation = cacheGeneration
    pending = (async () => {
      try {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(apiKey))
        if (generation !== cacheGeneration) return
        const scope = 'disy-hfsy-account-v1:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
        sessionScopes.set(apiKey, scope)
        const stored = row(JSON.parse(storage.getItem(scope) ?? '{}'))
        if (stored.version !== 1) return
        for (const path of Object.values(ACCOUNT_PATHS)) {
          const entry = row(row(stored.reads)[path]), fetchedAt = number(entry.fetchedAt), expiresAt = number(entry.expiresAt)
          const payload = cacheProjection(path, entry.payload)
          if (entry.payload && payload && fetchedAt !== null && expiresAt !== null && fetchedAt <= Date.now() && fetchedAt >= Date.now() - LAST_SUCCESS_MAX_AGE_MS) {
            const ttl = path === ACCOUNT_PATHS.status ? 60 * 60_000 : HFSY_ACCOUNT_REFRESH_INTERVAL_MS
            cachedAccountReads.set(accountReadKey(apiKey, path), { payload, fetchedAt, expiresAt: Math.min(expiresAt, fetchedAt + ttl) })
          }
          const failed = row(row(stored.failures)[path]), until = number(failed.until), status = number(failed.status)
          if (until !== null && until > Date.now() && until <= Date.now() + LAST_SUCCESS_MAX_AGE_MS) {
            const retry = until - Date.now()
            accountReadFailures.set(accountReadKey(apiKey, path), { until, error: new HfsyAccountError(status === 429 ? `HFSY 查询受限（HTTP 429），${Math.ceil(retry / 1000)} 秒后可手动刷新。` : '上次查询未成功，请稍后重试。', status ?? undefined, retry) })
          }
        }
      } catch { /* Invalid or unavailable session data is ignored. */ }
    })()
    restoredAccounts.set(apiKey, pending)
  }
  await pending
}

function clearAccount(apiKey: string) {
  accountVersions.set(apiKey, (accountVersions.get(apiKey) ?? 0) + 1)
  for (const path of Object.values(ACCOUNT_PATHS)) {
    cachedAccountReads.delete(accountReadKey(apiKey, path)); accountReadFailures.delete(accountReadKey(apiKey, path))
  }
  try { const scope = sessionScopes.get(apiKey); if (scope) accountSessionStorage()?.removeItem(scope) } catch { /* optional cache */ }
}

export function clearHfsyAccountCache() {
  cacheGeneration++
  cachedAccountReads.clear(); accountReadFailures.clear(); restoredAccounts.clear(); sessionScopes.clear(); pendingAccountReads.clear()
  try {
    const storage = accountSessionStorage()
    if (storage) for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index)
      if (key?.startsWith('disy-hfsy-account-v1:')) storage.removeItem(key)
    }
  } catch { /* optional cache */ }
}

/** Check HTTP before JSON: rate limits often return no body at all. */
export async function readHfsyAccountResponse(response: Response, apiKey = '') {
  const text = await response.text()
  let payload: unknown
  try { payload = text ? JSON.parse(text) : undefined } catch { /* classify below without displaying HTML or credentials */ }
  const result = row(payload)
  const detail = safeAccountMessage(result.message || row(result.error).message).replaceAll(apiKey || '\0', '[密钥已隐藏]')
  if (response.status === 429) {
    const header = response.headers.get('retry-after')
    const requested = header ? /^\d+(?:\.\d+)?$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now() : 60_000
    const retryAfterMs = Math.max(1000, Math.min(LAST_SUCCESS_MAX_AGE_MS, Number.isFinite(requested) ? requested : 60_000))
    throw new HfsyAccountError(`HFSY 请求过于频繁（HTTP 429），${Math.ceil(retryAfterMs / 1000)} 秒后再刷新。`, 429, retryAfterMs)
  }
  if (!response.ok) {
    const message = response.status === 401 ? 'HFSY 令牌验证失败，请检查当前连接的 API Key'
      : response.status === 403 ? '当前 HFSY 令牌没有账户查询权限'
      : `HFSY 账户查询失败（HTTP ${response.status}）`
    throw new HfsyAccountError(detail || message, response.status)
  }
  if (!payload || typeof payload !== 'object') throw new HfsyAccountError(text.trim().startsWith('<')
    ? `账户查询返回了网页（HTTP ${response.status}），请检查本地转发是否生效。`
    : `账户查询返回空或无效响应（HTTP ${response.status}），请稍后刷新。`, response.status)
  if (result.success === false || result.code !== undefined && ![true,0,200].includes(result.code as number | boolean)) throw new HfsyAccountError(detail || 'HFSY 账户查询未成功', response.status)
  return payload
}

/** Share in-flight reads across the toolbar, panel and React's development remounts. */
async function readAccount(path: string, apiKey: string, signal?: AbortSignal, force = false): Promise<unknown> {
  if (accountSessionStorage()) await restoreAccount(apiKey)
  signal?.throwIfAborted()
  const cacheKey = accountReadKey(apiKey, path)
  const cached = lastSuccess(apiKey, path)
  // Even explicit refreshes reuse very recent data to avoid bursts of account reads.
  if (cached && (force && !path.endsWith('/api/status') ? cached.fetchedAt + MANUAL_REFRESH_GAP_MS : cached.expiresAt) > Date.now()) return cached.payload
  const failure = accountReadFailures.get(cacheKey)
  if (failure && failure.until > Date.now()) {
    if (cached) return cached.payload
    throw new HfsyAccountError(failure.error.message, failure.error.status, failure.until - Date.now())
  }
  let pending = pendingAccountReads.get(cacheKey)
  if (!pending) {
    const generation = cacheGeneration
    const accountVersion = accountVersions.get(apiKey) ?? 0
    pending = withProviderDeadline(async requestSignal => {
      const response = await providerFetch(path, { method: 'GET', signal: requestSignal, cache: 'no-store', credentials: 'omit', headers: { Accept: 'application/json', 'X-DisyLab-HFSY-Base': 'https://www.hfsyapi.cn/v1', ...(path.endsWith('/api/status') ? {} : { Authorization: `Bearer ${apiKey.trim()}` }) } })
      const payload = await readHfsyAccountResponse(response, apiKey)
      if (generation !== cacheGeneration || accountVersion !== (accountVersions.get(apiKey) ?? 0)) throw new DOMException('账户缓存已清除', 'AbortError')
      if (path.endsWith('/api/usage/token/fund') && number(row(row(payload).data).balance) === null) throw new Error('余额接口未返回有效金额，请稍后重试')
      if (cachedAccountReads.size > 100) cachedAccountReads.clear()
      const fetchedAt = Date.now()
      cachedAccountReads.set(cacheKey, { payload, fetchedAt, expiresAt: fetchedAt + (path.endsWith('/api/status') ? 60 * 60_000 : HFSY_ACCOUNT_REFRESH_INTERVAL_MS) })
      accountReadFailures.delete(cacheKey)
      persistAccount(apiKey)
      return payload
    }).catch(error => {
      if (generation !== cacheGeneration || accountVersion !== (accountVersions.get(apiKey) ?? 0)) throw error
      if (error instanceof HfsyAccountError && [401,403].includes(error.status ?? 0)) {
        if (error.status === 401 || path === ACCOUNT_PATHS.fund) clearAccount(apiKey)
        else cachedAccountReads.delete(cacheKey)
        accountReadFailures.set(accountReadKey(apiKey, error.status === 401 ? ACCOUNT_PATHS.fund : path), { error, until: Date.now() + 60_000 })
        persistAccount(apiKey)
        throw error
      }
      const failed = error instanceof HfsyAccountError ? error : new HfsyAccountError(safeAccountMessage(error instanceof Error ? error.message : 'HFSY 查询失败').replaceAll(apiKey, '[密钥已隐藏]'))
      accountReadFailures.set(cacheKey, { error: failed, until: Date.now() + Math.max(60_000, failed.retryAfterMs) })
      persistAccount(apiKey)
      if (cached) return cached.payload
      throw failed
    }).finally(() => { if (pendingAccountReads.get(cacheKey) === pending) pendingAccountReads.delete(cacheKey) })
    pendingAccountReads.set(cacheKey, pending)
  }
  // A consumer may leave while another still needs the same bounded read.
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal?.reason ?? new DOMException('已取消', 'AbortError'))
    signal?.addEventListener('abort', abort, { once: true })
    pending!.then(resolve, reject).finally(() => signal?.removeEventListener('abort', abort))
    if (signal?.aborted) abort()
  })
}

export function isConnectedHfsyAccount(connection: { baseUrl: string; apiKey: string; enabled?: boolean; disconnected?: boolean }) {
  if (!connection.apiKey.trim() || connection.enabled === false || connection.disconnected) return false
  try { const url = new URL(connection.baseUrl.trim()); return url.protocol === 'https:' && !url.username && !url.password && !url.port && /^(?:(?:www|api|apigo)\.)?hfsyapi\.cn$/i.test(url.hostname) } catch { return false }
}

/** The fund endpoint already returns the account balance in CNY; do not convert it twice. */
export async function fetchHfsyBalance(apiKey: string, signal?: AbortSignal, force = false): Promise<{ amount: number; updatedAt: string; stale?: boolean; warning?: string }> {
  if (!apiKey.trim()) throw new Error('请先在 API 设置中连接 HFSY')
  const payload = row(await readAccount(ACCOUNT_PATHS.fund, apiKey.trim(), signal, force))
  const amount = number(row(payload.data).balance)
  if (amount === null) throw new Error('余额接口未返回有效金额，请稍后重试')
  const cached = getCachedHfsyBalance(apiKey.trim())
  return cached ?? { amount, updatedAt: new Date().toISOString() }
}

export function getCachedHfsyBalance(apiKey: string) {
  const cached = lastSuccess(apiKey.trim(), ACCOUNT_PATHS.fund)
  if (!cached) return null
  const amount = number(row(row(cached.payload).data).balance)
  if (amount === null) return null
  const failure = accountReadFailures.get(accountReadKey(apiKey.trim(), ACCOUNT_PATHS.fund))
  const stale = cached.expiresAt <= Date.now() || Boolean(failure)
  return { amount, updatedAt: new Date(cached.fetchedAt).toISOString(), stale, ...(failure ? { warning: failure.error.message } : {}) }
}

export async function restoreHfsyAccountCache(apiKey: string) {
  if (apiKey.trim()) await restoreAccount(apiKey.trim())
}

export function getCachedHfsyAccount(apiKey: string): HfsyAccountSnapshot | null {
  const payloads = Object.fromEntries(Object.entries(ACCOUNT_PATHS).flatMap(([name,path]) => {
    const cached = lastSuccess(apiKey.trim(),path)
    return cached ? [[name,cached.payload]] : []
  }))
  if (!payloads.fund && !payloads.key && !payloads.usage && !payloads.logs) return null
  const entries = Object.values(ACCOUNT_PATHS).filter(path => path !== ACCOUNT_PATHS.status).flatMap(path => {
    const cached = lastSuccess(apiKey.trim(), path)
    return cached ? [cached] : []
  })
  return { ...normalizeHfsyAccount(payloads), logsAvailable: Boolean(payloads.logs), stale: entries.some(entry => entry.expiresAt <= Date.now()) || Object.values(ACCOUNT_PATHS).some(path => accountReadFailures.has(accountReadKey(apiKey.trim(),path))), updatedAt: new Date(Math.min(...entries.map(entry => entry.fetchedAt))).toISOString() }
}

/** HFSY billing usage is in cents; key usage and logs are in raw platform quota. */
export function normalizeHfsyAccount(input: { fund?: unknown; subscription?: unknown; usage?: unknown; key?: unknown; status?: unknown; logs?: unknown; warnings?: string[] }): HfsyAccountSnapshot {
  const subscription = row(input.subscription), usage = row(input.usage), key = row(row(input.key).data), status = row(row(input.status).data)
  const quota = number(status.quota_per_unit)
  const quotaPerUnit = quota !== null && quota > 0 ? quota : 500_000
  const exchange = number(status.usd_exchange_rate) ?? number(status.price)
  // Match HFSY's Chinese website display using its own conversion setting.
  const currency = exchange !== null && exchange > 0 || number(row(row(input.fund).data).balance) !== null ? 'CNY' : 'USD'
  const rate = currency === 'CNY' ? exchange !== null && exchange > 0 ? exchange : 0 : 1
  // A successful CNY fund balance does not establish a USD/quota conversion.
  const convert = (value: number | null) => value === null ? null : value === 0 ? 0 : rate > 0 ? value * rate : null
  const grantedRaw = number(subscription.hard_limit_usd), usageRaw = number(usage.total_usage)
  const granted = convert(grantedRaw)
  const spent = convert(usageRaw === null ? null : usageRaw / 100)
  const available = number(row(row(input.fund).data).balance)
  const keyUnlimited = key.unlimited_quota === true
  const keyUsed = number(key.total_used), keyLeft = number(key.total_available)
  const data = row(input.logs).data
  const records = Array.isArray(data) ? data : Array.isArray(row(data).items) ? row(data).items as unknown[] : []
  const logs = records.map((value, index): HfsyAccountLog => {
    const item = row(value), type = number(item.type), cost = number(item.quota), useTime = number(item.use_time)
    return { id: String(item.id ?? `record-${index}`), time: number(item.created_at) ?? 0, model: String(item.model_name ?? '未标注模型').slice(0, 160), kind: type === 2 ? 'charge' : type === 6 ? 'refund' : type === 5 ? 'error' : 'other', amount: convert(cost === null ? null : Math.abs(cost) / quotaPerUnit), promptTokens: number(item.prompt_tokens) ?? 0, completionTokens: number(item.completion_tokens) ?? 0, seconds: useTime, requestId: String(item.request_id ?? '').slice(0, 160), taskId: String(item.task_id ?? '').slice(0, 160), message: safeAccountMessage(item.content) }
  }).sort((a, b) => b.time - a.time)
  const expiry = number(key.expires_at)
  return { currency, rate, available, granted, spent, keyAvailable: keyUnlimited ? null : convert(keyLeft === null ? null : keyLeft / quotaPerUnit), keySpent: convert(keyUsed === null ? null : keyUsed / quotaPerUnit), keyUnlimited, expiresAt: expiry !== null && expiry > 0 ? expiry : null, logs, warnings: [...(input.warnings ?? []), ...(rate === 0 ? ['用量换算信息暂不可用；账号余额可正常显示，其他金额待重新查询后更新。'] : [])], updatedAt: new Date().toISOString() }
}

export async function fetchHfsyAccount(apiKey: string, signal?: AbortSignal, force = false, includeLogs = true): Promise<HfsyAccountSnapshot> {
  if (!apiKey.trim()) throw new Error('请先在 API 设置中连接 HFSY')
  apiKey = apiKey.trim()
  if (accountSessionStorage()) await restoreAccount(apiKey)
  const generation = cacheGeneration, version = accountVersions.get(apiKey) ?? 0
  const checkCurrent = () => {
    signal?.throwIfAborted()
    if (generation !== cacheGeneration || version !== (accountVersions.get(apiKey) ?? 0)) {
      const failure = accountReadFailures.get(accountReadKey(apiKey, ACCOUNT_PATHS.fund))?.error
      if (failure && [401,403].includes(failure.status ?? 0)) throw failure
      throw new DOMException('账户已切换或缓存已清除', 'AbortError')
    }
  }
  const paths = Object.entries(ACCOUNT_PATHS).filter(([name]) => includeLogs || name !== 'logs')
  const payloads: Record<string, unknown> = Object.fromEntries(Object.entries(ACCOUNT_PATHS).flatMap(([name,path]) => {
    const cached = lastSuccess(apiKey,path)
    return cached ? [[name,cached.payload]] : []
  })), warnings: string[] = []
  let retryAt: number | undefined
  let stale = false
  for (const [name,path] of paths) {
    checkCurrent()
    try {
      payloads[name] = await readAccount(path,apiKey,signal,force)
      checkCurrent()
      const failure = accountReadFailures.get(accountReadKey(apiKey,path))
      if (failure) {
        stale = true
        warnings.push(`${({ fund: '账号余额', usage: '累计用量', key: '密钥额度', status: '计价单位', logs: '使用日志' } as Record<string,string>)[name]}：${failure.error.message}（保留上次成功数据）`)
        if (failure.error.status === 429) { retryAt = failure.until + 1000; break }
      }
    }
    catch (error) {
      if (error instanceof HfsyAccountError && (error.status === 401 || error.status === 403 && name === 'fund')) throw error
      checkCurrent()
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      delete payloads[name]
      const message = safeAccountMessage(error instanceof Error ? error.message : error)
      warnings.push(`${({ fund: '账号余额', subscription: '账户额度', usage: '累计用量', key: '密钥额度', status: '计价单位', logs: '使用日志' } as Record<string,string>)[name]}：${message}`)
      if (error instanceof HfsyAccountError && [401,403,429].includes(error.status ?? 0)) {
        if (error.status === 429) retryAt = Date.now() + error.retryAfterMs + 1000
        if (!payloads.fund && !payloads.key && !payloads.logs) throw error
        break
      }
    }
  }
  checkCurrent()
  if (!payloads.fund && !payloads.key && !payloads.usage && !payloads.logs) throw new Error(warnings.join('；') || '未能读取 HFSY 账户数据')
  const cached = getCachedHfsyAccount(apiKey)
  return { ...normalizeHfsyAccount({ ...payloads, warnings }), updatedAt: cached?.updatedAt ?? new Date().toISOString(), stale: stale || cached?.stale, logsAvailable: Object.hasOwn(payloads,'logs'), ...(retryAt ? { retryAt } : {}) }
}

/** Log reads are explicit and do not refresh the balance or billing endpoints. */
export async function fetchHfsyAccountLogs(apiKey: string, signal?: AbortSignal) {
  if (!apiKey.trim()) throw new Error('请先在 API 设置中连接 HFSY')
  apiKey = apiKey.trim()
  await readAccount(ACCOUNT_PATHS.logs, apiKey, signal, true)
  const snapshot = getCachedHfsyAccount(apiKey)
  if (!snapshot) throw new DOMException('账户已切换或缓存已清除', 'AbortError')
  const failed = accountReadFailures.get(accountReadKey(apiKey, ACCOUNT_PATHS.logs))
  return { ...snapshot, warnings: failed ? [`使用日志：${failed.error.message}（保留上次成功记录）`] : [], ...(failed?.error.status === 429 ? { retryAt: failed.until + 1000 } : {}) }
}
