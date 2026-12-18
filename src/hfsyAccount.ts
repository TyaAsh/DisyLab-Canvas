import { providerFetch, withProviderDeadline } from './providerTransport'

export type HfsyAccountLog = { id: string; time: number; model: string; kind: 'charge' | 'refund' | 'error' | 'other'; amount: number | null; promptTokens: number; completionTokens: number; seconds: number | null; requestId: string; taskId: string; message: string }
export type HfsyAccountSnapshot = { currency: 'CNY' | 'USD'; rate: number; available: number | null; spent: number | null; granted: number | null; keyAvailable: number | null; keySpent: number | null; keyUnlimited: boolean; expiresAt: number | null; logs: HfsyAccountLog[]; warnings: string[]; updatedAt: string }
type Row = Record<string, unknown>
const row = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const number = (value: unknown): number | null => value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value) : null
export const safeAccountMessage = (value: unknown) => String(value ?? '').replace(/sk-[\w-]{6,}/gi, '[密钥已隐藏]').replace(/Bearer\s+\S+/gi, 'Bearer [隐藏]').replace(/https?:\/\/[^\s"<>]+/gi, '[链接已隐藏]').slice(0, 240)

/** HFSY billing usage is in cents; key usage and logs are in raw platform quota. */
export function normalizeHfsyAccount(input: { fund?: unknown; subscription?: unknown; usage?: unknown; key?: unknown; status?: unknown; logs?: unknown; warnings?: string[] }): HfsyAccountSnapshot {
  const subscription = row(input.subscription), usage = row(input.usage), key = row(row(input.key).data), status = row(row(input.status).data)
  const quota = number(status.quota_per_unit)
  const quotaPerUnit = quota !== null && quota > 0 ? quota : 500_000
  const exchange = number(status.usd_exchange_rate) ?? number(status.price)
  // Match HFSY's Chinese website display using its own conversion setting.
  const currency = exchange !== null && exchange > 0 || number(row(row(input.fund).data).balance) !== null ? 'CNY' : 'USD'
  const rate = currency === 'CNY' ? exchange ?? 1 : 1
  const grantedRaw = number(subscription.hard_limit_usd), usageRaw = number(usage.total_usage)
  const granted = grantedRaw === null ? null : grantedRaw * rate
  const spent = usageRaw === null ? null : usageRaw / 100 * rate
  const available = number(row(row(input.fund).data).balance)
  const keyUnlimited = key.unlimited_quota === true
  const keyUsed = number(key.total_used), keyLeft = number(key.total_available)
  const data = row(input.logs).data
  const records = Array.isArray(data) ? data : Array.isArray(row(data).items) ? row(data).items as unknown[] : []
  const logs = records.map((value, index): HfsyAccountLog => {
    const item = row(value), type = number(item.type), cost = number(item.quota), useTime = number(item.use_time)
    return { id: String(item.id ?? `record-${index}`), time: number(item.created_at) ?? 0, model: String(item.model_name ?? '未标注模型').slice(0, 160), kind: type === 2 ? 'charge' : type === 6 ? 'refund' : type === 5 ? 'error' : 'other', amount: cost === null ? null : Math.abs(cost) / quotaPerUnit * rate, promptTokens: number(item.prompt_tokens) ?? 0, completionTokens: number(item.completion_tokens) ?? 0, seconds: useTime, requestId: String(item.request_id ?? '').slice(0, 160), taskId: String(item.task_id ?? '').slice(0, 160), message: safeAccountMessage(item.content) }
  }).sort((a, b) => b.time - a.time)
  const expiry = number(key.expires_at)
  return { currency, rate, available, granted, spent, keyAvailable: keyUnlimited || keyLeft === null ? null : keyLeft / quotaPerUnit * rate, keySpent: keyUsed === null ? null : keyUsed / quotaPerUnit * rate, keyUnlimited, expiresAt: expiry !== null && expiry > 0 ? expiry : null, logs, warnings: input.warnings ?? [], updatedAt: new Date().toISOString() }
}

export async function fetchHfsyAccount(apiKey: string, signal?: AbortSignal): Promise<HfsyAccountSnapshot> {
  if (!apiKey.trim()) throw new Error('请先在 API 设置中连接 HFSY')
  const paths = {
    fund: '/hfsy/__root__/api/usage/token/fund',
    subscription: '/hfsy/dashboard/billing/subscription', usage: '/hfsy/dashboard/billing/usage',
    key: '/hfsy/__root__/api/usage/token/', status: '/hfsy/__root__/api/status', logs: '/hfsy/__root__/api/log/token',
  }
  const results = await Promise.allSettled(Object.entries(paths).map(async ([name, path]) => {
    const data = await withProviderDeadline(async requestSignal => {
      const response = await providerFetch(path, { signal: requestSignal, cache: 'no-store', credentials: 'omit', headers: { Accept: 'application/json', 'X-DisyLab-Hfsy-Base': 'https://www.hfsyapi.cn/v1', ...(name === 'status' ? {} : { Authorization: `Bearer ${apiKey.trim()}` }) } })
      let payload: unknown
      try { payload = await response.json() } catch { throw new Error('平台返回了无法识别的账户数据') }
      const result = row(payload)
      if (!response.ok || result.success === false || result.code !== undefined && ![true, 0, 200].includes(result.code as number | boolean)) throw new Error(safeAccountMessage(result.message || row(result.error).message) || `查询失败（HTTP ${response.status}）`)
      return payload
    }, signal, 30_000)
    return [name, data] as const
  }))
  signal?.throwIfAborted()
  const payloads: Record<string, unknown> = {}, warnings: string[] = []
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') payloads[result.value[0]] = result.value[1]
    else warnings.push(`${({ fund: '账号余额', subscription: '账户额度', usage: '累计用量', key: '密钥额度', status: '计价单位', logs: '使用日志' } as Record<string, string>)[Object.keys(paths)[index]]}：${safeAccountMessage(result.reason instanceof Error ? result.reason.message : result.reason)}`)
  })
  if (!payloads.fund && !payloads.key && !payloads.logs) throw new Error(warnings.join('；') || '未能读取 HFSY 账户数据')
  return normalizeHfsyAccount({ ...payloads, warnings })
}
