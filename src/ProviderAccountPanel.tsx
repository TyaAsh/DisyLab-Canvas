import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, RefreshCw, Search } from 'lucide-react'
import type { ApiConnection } from './store'
import { fetchHfsyAccount, type HfsyAccountSnapshot } from './hfsyAccount'
import './provider-account.css'

export function ProviderAccountPanel({ connections, onConfigure }: { connections: ApiConnection[]; onConfigure: () => void }) {
  const available = connections.filter(c => /^https:\/\/(?:www\.|api\.|apigo\.)?hfsyapi\.cn(?:\/|$)/i.test(c.baseUrl) && c.apiKey && !c.disconnected)
  const [connectionId, setConnectionId] = useState(available[0]?.id ?? '')
  const connection = available.find(c => c.id === connectionId) ?? available[0]
  const [snapshot, setSnapshot] = useState<HfsyAccountSnapshot | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState(''), [refresh, setRefresh] = useState(0)
  const [query, setQuery] = useState(''), [period, setPeriod] = useState('all'), [page, setPage] = useState(0)
  useEffect(() => {
    setSnapshot(null); setError(''); setPage(0)
    if (!connection) return
    const controller = new AbortController()
    setLoading(true)
    void fetchHfsyAccount(connection.apiKey, controller.signal).then(data => { if (!controller.signal.aborted) setSnapshot(data) }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '账户查询失败') }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [connection?.id, connection?.apiKey, refresh])
  const logs = useMemo(() => {
    const cutoff = period === 'day' ? Date.now() / 1000 - 86400 : period === 'week' ? Date.now() / 1000 - 7 * 86400 : 0
    return (snapshot?.logs ?? []).filter(log => log.time >= cutoff && `${log.model} ${log.requestId} ${log.taskId}`.toLowerCase().includes(query.toLowerCase().trim()))
  }, [snapshot, query, period])
  useEffect(() => setPage(0), [query, period])
  const money = (amount: number | null | undefined, detail = false) => amount == null ? '暂不可用' : new Intl.NumberFormat('zh-CN', { style: 'currency', currency: snapshot?.currency ?? 'USD', maximumFractionDigits: detail ? 6 : 2 }).format(amount)
  if (!connection) return <section className="provider-account-panel"><div className="account-empty"><strong>先连接 HFSY，再查看余额与记录</strong><p>使用已配置的密钥查询，不需要在这里重复填写。</p><button type="button" onClick={onConfigure}>打开连接设置</button></div></section>
  return <section className="provider-account-panel" aria-label="HFSY 余额与用量">
    <div className="account-toolbar"><div><strong>HFSY</strong>{available.length > 1 ? <select aria-label="选择 HFSY 连接" value={connection.id} onChange={e => setConnectionId(e.target.value)}>{available.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select> : <span>{connection.name}</span>}</div><button type="button" onClick={() => setRefresh(n => n + 1)} disabled={loading}>{loading ? <LoaderCircle size={14} className="is-spinning"/> : <RefreshCw size={14}/>}刷新</button></div>
    <div className="account-metrics" aria-busy={loading}>
      <div><span>HFSY 账号余额</span><strong>{loading ? '查询中…' : money(snapshot?.available)}</strong><small>直接读取账号余额接口</small></div>
      <div><span>累计使用</span><strong>{loading ? '查询中…' : money(snapshot?.spent)}</strong><small>平台账单口径，包含其他调用记录</small></div>
      <div><span>当前密钥额度</span><strong className={snapshot?.keyUnlimited ? 'is-text' : ''}>{loading ? '查询中…' : snapshot?.keyUnlimited ? '不设单独上限' : money(snapshot?.keyAvailable)}</strong><small>{snapshot?.keyUnlimited ? '使用账户余额，并非无限余额' : '只属于当前密钥的可用额度'}</small></div>
      <div><span>当前密钥已用</span><strong>{loading ? '查询中…' : money(snapshot?.keySpent)}</strong><small>{snapshot?.expiresAt ? `到期：${new Date(snapshot.expiresAt * 1000).toLocaleDateString('zh-CN')}` : '独立统计当前密钥'}</small></div>
    </div>
    {error && <p className="account-error" role="alert">{error}<button type="button" onClick={() => setRefresh(n => n + 1)}>重试</button></p>}
    {!!snapshot?.warnings.length && <div className="account-warnings" role="status">{snapshot.warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}
    <div className="account-log-heading"><div><h3>使用日志</h3><p>当前密钥的最近记录；扣费记录不等同于生成成功。</p></div><a href="https://www.hfsyapi.cn/console/log" target="_blank" rel="noreferrer">HFSY 控制台<ExternalLink size={12}/></a></div>
    <div className="account-log-filters"><label><Search size={14}/><input aria-label="筛选模型或请求编号" placeholder="模型、请求编号" value={query} onChange={e => setQuery(e.target.value)}/></label><select aria-label="日志时间范围" value={period} onChange={e => setPeriod(e.target.value)}><option value="all">全部已返回记录</option><option value="day">近 24 小时</option><option value="week">近 7 天</option></select></div>
    <div className="account-table-scroll"><table className="account-log-table"><thead><tr><th>时间 / 模型</th><th>记录</th><th>费用</th><th>Token</th><th>耗时</th></tr></thead><tbody>{logs.slice(page * 20, page * 20 + 20).map(log => <tr key={log.id}><td><time>{log.time ? new Date(log.time * 1000).toLocaleString('zh-CN') : '时间未提供'}</time><strong title={log.model}>{log.model}</strong>{(log.requestId || log.taskId) && <small title={log.requestId || log.taskId}>{log.requestId || log.taskId}</small>}</td><td><span className={`account-log-kind is-${log.kind}`}>{log.kind === 'charge' ? '扣费' : log.kind === 'refund' ? '退款' : log.kind === 'error' ? '错误' : '其他'}</span>{log.message && <small className="account-log-message" title={log.message}>{log.message}</small>}</td><td>{log.kind === 'refund' ? '+' : ''}{money(log.amount, true)}</td><td>{log.promptTokens + log.completionTokens ? (log.promptTokens + log.completionTokens).toLocaleString('zh-CN') : '—'}</td><td>{log.seconds == null ? '—' : `${log.seconds}s`}</td></tr>)}</tbody></table>{!logs.length && <div className="account-table-empty">{loading ? '正在读取平台记录…' : error ? '查询暂未完成，请重试。' : '没有符合条件的已返回记录。'}</div>}</div>
    <div className="account-log-footer"><span>已返回 {snapshot?.logs.length ?? 0} 条 · 筛选后 {logs.length} 条</span><div><button type="button" aria-label="上一页日志" disabled={!page} onClick={() => setPage(n => Math.max(0, n - 1))}><ChevronLeft size={14}/></button><span>{page + 1} / {Math.max(1, Math.ceil(logs.length / 20))}</span><button type="button" aria-label="下一页日志" disabled={(page + 1) * 20 >= logs.length} onClick={() => setPage(n => n + 1)}><ChevronRight size={14}/></button></div></div>
    <p className="account-data-note">金额按 HFSY 接口与官网换算设置展示。日志范围只包含当前密钥已返回的记录，完整历史与最终结算以平台为准。{snapshot && ` 更新于 ${new Date(snapshot.updatedAt).toLocaleTimeString('zh-CN')}。`}</p>
  </section>
}
