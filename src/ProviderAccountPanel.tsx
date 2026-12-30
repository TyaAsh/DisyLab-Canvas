import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, RefreshCw, Search } from 'lucide-react'
import type { ApiConnection } from './store'
import { HfsySuccessRates } from './HfsySuccessRatePanel'
import { fetchHfsyAccount, fetchHfsyAccountLogs, getCachedHfsyAccount, HfsyAccountError, isConnectedHfsyAccount, restoreHfsyAccountCache, type HfsyAccountSnapshot } from './hfsyAccount'
import './provider-account.css'
import { getIntlLocale } from './i18n/core'
import { useLocale } from './i18n/react'

export function ProviderAccountPanel({ connections, onConfigure, selectedConnectionId, onConnectionChange, onRefresh }: { connections: ApiConnection[]; onConfigure: () => void; selectedConnectionId?: string; onConnectionChange?: (id: string) => void; onRefresh?: () => void }) {
  useLocale()
  const available = connections.filter(isConnectedHfsyAccount)
  const [connectionId, setConnectionId] = useState(available[0]?.id ?? '')
  const connection = available.find(c => c.id === (selectedConnectionId ?? connectionId)) ?? available[0]
  const [result, setResult] = useState<{ snapshot: HfsyAccountSnapshot; connectionId: string; apiKey: string } | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState(''), [refresh, setRefresh] = useState(0)
  const snapshot = result?.connectionId === connection?.id && result?.apiKey === connection?.apiKey ? result?.snapshot : null
  const [query, setQuery] = useState(''), [period, setPeriod] = useState('all'), [page, setPage] = useState(0)
  const [retryAt, setRetryAt] = useState(0)
  const [logsLoading, setLogsLoading] = useState(false), [logsError, setLogsError] = useState(''), [logsRetryAt, setLogsRetryAt] = useState(0)
  const logRequest = useRef<AbortController | null>(null)
  useEffect(() => {
    setLogsError(''); setLogsRetryAt(0); setLogsLoading(false)
    return () => logRequest.current?.abort()
  }, [connection?.id, connection?.apiKey])
  useEffect(() => {
    if (!logsRetryAt) return
    const timer = window.setTimeout(() => setLogsRetryAt(0), Math.max(0, logsRetryAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [logsRetryAt])
  const loadLogs = async () => {
    if (!connection || logsLoading || logsRetryAt > Date.now()) return
    logRequest.current?.abort()
    const controller = new AbortController(); logRequest.current = controller
    setLogsLoading(true); setLogsError('')
    try {
      const data = await fetchHfsyAccountLogs(connection.apiKey, controller.signal)
      if (!controller.signal.aborted) { setResult({ snapshot: data, connectionId: connection.id, apiKey: connection.apiKey }); setLogsRetryAt(data.retryAt ?? 0) }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setLogsError(reason instanceof Error ? reason.message : '使用日志查询失败')
        if (reason instanceof HfsyAccountError && reason.status === 429) setLogsRetryAt(Date.now() + reason.retryAfterMs + 1000)
        if (reason instanceof HfsyAccountError && [401,403].includes(reason.status ?? 0)) { if (reason.status === 401) { setResult(null); onRefresh?.() } else setResult(previous => previous ? { ...previous, snapshot: { ...previous.snapshot, logs: [], logsAvailable: false } } : null) }
      }
    } finally { if (!controller.signal.aborted) setLogsLoading(false) }
  }
  const refreshRequested = useRef(false)
  const refreshAccount = () => { refreshRequested.current = true; setRefresh(value => value + 1) }
  useEffect(() => {
    if (!retryAt) return
    const timer = window.setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [retryAt])
  useEffect(() => {
    setError(''); setPage(0); setRetryAt(0)
    const force = refreshRequested.current
    refreshRequested.current = false
    if (!connection) { setLoading(false); return }
    const controller = new AbortController()
    setLoading(true)
    void (async () => {
      await restoreHfsyAccountCache(connection.apiKey)
      const previous = getCachedHfsyAccount(connection.apiKey)
      if (previous && !controller.signal.aborted) setResult({ snapshot: previous, connectionId: connection.id, apiKey: connection.apiKey })
      return fetchHfsyAccount(connection.apiKey, controller.signal, force, false)
    })().then(data => { if (!controller.signal.aborted) { setResult({ snapshot: data, connectionId: connection.id, apiKey: connection.apiKey }); setRetryAt(data.retryAt ?? 0); onRefresh?.() } }).catch(reason => { if (!controller.signal.aborted) {
      setError(reason instanceof Error ? reason.message : '账户查询失败')
      if (reason instanceof HfsyAccountError && reason.status === 429) setRetryAt(Date.now() + reason.retryAfterMs + 1000)
      if (reason instanceof HfsyAccountError && [401,403].includes(reason.status ?? 0)) { setResult(null); onRefresh?.() }
    } }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [connection?.id, connection?.apiKey, refresh])
  const logs = useMemo(() => {
    const cutoff = period === 'day' ? Date.now() / 1000 - 86400 : period === 'week' ? Date.now() / 1000 - 7 * 86400 : 0
    return (snapshot?.logs ?? []).filter(log => log.time >= cutoff && `${log.model} ${log.requestId} ${log.taskId}`.toLowerCase().includes(query.toLowerCase().trim()))
  }, [snapshot, query, period])
  useEffect(() => setPage(0), [query, period])
  const money = (amount: number | null | undefined, detail = false) => amount == null ? '暂不可用' : new Intl.NumberFormat(getIntlLocale(), { style: 'currency', currency: snapshot?.currency ?? 'USD', maximumFractionDigits: detail ? 6 : 2 }).format(amount)
  const emptyLogs = logsLoading ? '正在读取平台记录…' : logsError ? '使用日志未能更新，请稍后手动重试。' : !snapshot?.logsAvailable ? '点击“读取日志”查看最近记录。' : '没有符合条件的已返回记录。'
  if (!connection) return <section className="provider-account-panel"><div className="account-empty"><strong>先连接 HFSY，再查看余额与记录</strong><p>使用已配置的密钥查询，不需要在这里重复填写。</p><button type="button" onClick={onConfigure}>打开连接设置</button></div></section>
  return <section className="provider-account-panel" aria-label="HFSY 余额与用量">
    <div className="account-toolbar"><div><strong>HFSY</strong>{available.length > 1 ? <select aria-label="选择 HFSY 连接" value={connection.id} onChange={e => { setConnectionId(e.target.value); onConnectionChange?.(e.target.value) }}>{available.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select> : <span>{connection.name}</span>}</div><button type="button" onClick={refreshAccount} disabled={loading || logsLoading || retryAt > Date.now()}>{loading ? <LoaderCircle size={14} className="is-spinning"/> : <RefreshCw size={14}/>}刷新余额与用量</button></div>
    <div className="account-metrics" aria-busy={loading}>
      <div><span>HFSY 账号余额</span><strong>{loading && !snapshot ? '查询中…' : money(snapshot?.available)}</strong><small>直接读取账号余额接口</small></div>
      <div><span>累计使用</span><strong>{loading && !snapshot ? '查询中…' : money(snapshot?.spent)}</strong><small>平台账单口径，包含其他调用记录</small></div>
      <div><span>当前密钥额度</span><strong className={snapshot?.keyUnlimited ? 'is-text' : ''}>{loading && !snapshot ? '查询中…' : snapshot?.keyUnlimited ? '不设单独上限' : money(snapshot?.keyAvailable)}</strong><small>{snapshot?.keyUnlimited ? '使用账户余额，并非无限余额' : '只属于当前密钥的可用额度'}</small></div>
      <div><span>当前密钥已用</span><strong>{loading && !snapshot ? '查询中…' : money(snapshot?.keySpent)}</strong><small>{snapshot?.expiresAt ? `到期：${new Date(snapshot.expiresAt * 1000).toLocaleDateString(getIntlLocale())}` : '独立统计当前密钥'}</small></div>
    </div>
    <HfsySuccessRates models={connection.models} baseUrl={connection.baseUrl} />
    {snapshot?.stale && <p className="account-stale-note" role="status">部分数据为上次成功记录，当前尚未更新。记录时间：{new Date(snapshot.updatedAt).toLocaleString(getIntlLocale())}。</p>}
    {error && <p className="account-error" role="alert">{error}<button type="button" disabled={loading || retryAt > Date.now()} onClick={refreshAccount}>{retryAt > Date.now() ? '冷却中' : '重试'}</button></p>}
    {!!snapshot?.warnings.length && <div className="account-warnings" role="status">{snapshot.warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}
    <div className="account-log-heading"><div><h3>使用日志</h3><p>按需读取当前密钥的最近记录；扣费记录不等同于生成成功。</p></div><div className="account-log-actions"><button type="button" onClick={() => void loadLogs()} disabled={loading || logsLoading || logsRetryAt > Date.now()}>{logsLoading ? <LoaderCircle size={14} className="is-spinning"/> : <RefreshCw size={14}/>} {logsRetryAt > Date.now() ? '日志冷却中' : snapshot?.logsAvailable ? '刷新日志' : '读取日志'}</button><a href="https://www.hfsyapi.cn/console/log" target="_blank" rel="noreferrer">HFSY 控制台<ExternalLink size={12}/></a></div></div>
    {logsError && <p className="account-warnings" role="status">{logsError} 余额与用量保留显示。</p>}
    <div className="account-log-filters"><label><Search size={14}/><input aria-label="筛选模型或请求编号" placeholder="模型、请求编号" value={query} onChange={e => setQuery(e.target.value)}/></label><select aria-label="日志时间范围" value={period} onChange={e => setPeriod(e.target.value)}><option value="all">全部已返回记录</option><option value="day">近 24 小时</option><option value="week">近 7 天</option></select></div>
    <div className="account-table-scroll"><table className="account-log-table"><thead><tr><th>时间 / 模型</th><th>记录</th><th>费用</th><th>Token</th><th>耗时</th></tr></thead><tbody>{logs.slice(page * 20, page * 20 + 20).map(log => <tr key={log.id}><td><time>{log.time ? new Date(log.time * 1000).toLocaleString(getIntlLocale()) : '时间未提供'}</time><strong title={log.model}>{log.model}</strong>{(log.requestId || log.taskId) && <small title={log.requestId || log.taskId}>{log.requestId || log.taskId}</small>}</td><td><span className={`account-log-kind is-${log.kind}`}>{log.kind === 'charge' ? '扣费' : log.kind === 'refund' ? '退款' : log.kind === 'error' ? '错误' : '其他'}</span>{log.message && <small className="account-log-message" title={log.message}>{log.message}</small>}</td><td>{log.kind === 'refund' ? '+' : ''}{money(log.amount, true)}</td><td>{log.promptTokens + log.completionTokens ? (log.promptTokens + log.completionTokens).toLocaleString(getIntlLocale()) : '—'}</td><td>{log.seconds == null ? '—' : `${log.seconds}s`}</td></tr>)}</tbody></table>{!logs.length && <div className="account-table-empty">{emptyLogs}</div>}</div>
    <div className="account-log-footer"><span>{`已返回 ${snapshot?.logs.length ?? 0} 条记录 · 筛选后 ${logs.length} 条记录`}</span><div><button type="button" aria-label="上一页日志" disabled={!page} onClick={() => setPage(n => Math.max(0, n - 1))}><ChevronLeft size={14}/></button><span>{page + 1} / {Math.max(1, Math.ceil(logs.length / 20))}</span><button type="button" aria-label="下一页日志" disabled={(page + 1) * 20 >= logs.length} onClick={() => setPage(n => n + 1)}><ChevronRight size={14}/></button></div></div>
    <p className="account-data-note">余额每 5 分钟自动更新，后台隐藏时暂停；用量打开时读取，日志点击后单独读取，5 分钟内复用。查询失败时保留并标明上次成功数据。金额按 HFSY 接口与官网换算设置展示，完整历史与最终结算以平台为准。{snapshot && ` 数据时间 ${new Date(snapshot.updatedAt).toLocaleString(getIntlLocale())}。`}</p>
  </section>
}
