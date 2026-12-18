import { useEffect, useMemo, useState } from 'react'
import { LoaderCircle, RefreshCw, Search } from 'lucide-react'
import type { ApiSettings, ApiModelConfig } from './store'
import { fetchRemoteModels } from './imageApi'
import { providerFetch } from './providerTransport'
import { defaultMediaModelEnabled } from './modelCatalog'
import './desktop-models.css'

const brand = (id: string) => /seed|doubao|sd-/.test(id) ? 'ByteDance' : /claude/.test(id) ? 'Anthropic' : /gpt|o[1-9]/.test(id) ? 'OpenAI' : /kling/.test(id) ? 'Kling' : /wan-/.test(id) ? 'Alibaba' : /gemini|banana|veo/.test(id) ? 'Google' : /deepseek/.test(id) ? 'DeepSeek' : /grok/.test(id) ? 'xAI' : 'HFSY'
const kinds: Record<string, string> = { all: '全部', text: '文本', image: '图片', video: '视频', audio: '音频', unknown: '其他' }
export async function refreshDesktopModels(settings: ApiSettings): Promise<ApiSettings> {
  const connection = settings.connections.find(c => c.id === 'desktop-hfsy')
  if (!connection) return settings
  const models = await fetchRemoteModels(connection)
  const previous = new Map(connection.models.map(model => [model.id, model]))
  const next: ApiModelConfig[] = models.map(model => ({ ...model, enabled: previous.get(model.id)?.enabled ?? (defaultMediaModelEnabled(model) || model.id === 'kling-4.5-480' || model.id === 'deepseek-v4-pro' || /claude/.test(model.id)), manuallyEnabled: previous.get(model.id)?.manuallyEnabled }))
  return { ...settings, connections: [{ ...connection, models: next, modelsFetchedAt: new Date().toISOString() }] }
}
export function DesktopModelPanel({ settings, onChange }: { settings: ApiSettings; onChange: (settings: ApiSettings) => void }) {
  const connection = settings.connections.find(c => c.id === 'desktop-hfsy')
  const [query, setQuery] = useState(''), [kind, setKind] = useState('all'), [busy, setBusy] = useState(false), [notice, setNotice] = useState('')
  const [prices, setPrices] = useState<Record<string, { input: number; output: number }>>({})
  const models = useMemo(() => (connection?.models ?? []).filter(model => (kind === 'all' || kind === model.capability) && `${model.id} ${model.metadata?.description} ${brand(model.id)}`.toLowerCase().includes(query.trim().toLowerCase())), [connection, query, kind])
  useEffect(() => {
    const controller = new AbortController()
    void providerFetch('/hfsy/__root__/api/pricing', { signal: controller.signal, headers: { 'X-DisyLab-Hfsy-Base': 'https://www.hfsyapi.cn/v1' } }).then(async response => {
      if (!response.ok) throw new Error('价格暂不可用')
      const data = await response.json() as { data?: { model_name: string; quota_type: number; model_ratio: number; completion_ratio: number }[]; group_ratio?: Record<string, number> }
      const ratio = Number(data.group_ratio?.default ?? 1)
      const rows = (data.data ?? []).filter(row => row.quota_type === 0 && Number.isFinite(Number(row.model_ratio)) && Number.isFinite(Number(row.completion_ratio)))
      if (!controller.signal.aborted) setPrices(Object.fromEntries(rows.map(row => [row.model_name, { input: row.model_ratio * 2 * ratio, output: row.model_ratio * 2 * ratio * row.completion_ratio }])))
    }).catch(() => undefined)
    return () => controller.abort()
  }, [])
  const refresh = async () => { setBusy(true); setNotice(''); try { const next = await refreshDesktopModels(settings); onChange(next); setNotice('已核对账号可用模型与公开价格目录。') } catch (e) { setNotice(e instanceof Error ? e.message : '更新失败') } finally { setBusy(false) } }
  const toggle = (id: string, enabled: boolean) => { if (connection) onChange({ ...settings, connections: [{ ...connection, models: connection.models.map(model => model.id === id ? { ...model, enabled, manuallyEnabled: true } : model) }] }) }
  return <section className="desktop-model-panel" aria-label="模型目录"><header><div><span className="desktop-model-provider">HFSY · 私人连接</span><h3>选择你的创作模型</h3><p>开启后可在节点和 MCP 中使用。密钥由系统凭据库保管。</p></div><button type="button" onClick={() => void refresh()} disabled={busy}>{busy ? <LoaderCircle size={14} className="is-spinning"/> : <RefreshCw size={14}/>}更新目录</button></header>
    <div className="desktop-model-tools"><label><Search size={15}/><input aria-label="搜索模型" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索名称、品牌或能力"/></label><div role="group" aria-label="模型类型">{['all','text','image','video','audio'].map(value => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>{kinds[value]}</button>)}</div></div>
    <div className="desktop-model-summary"><span>{models.length} 个模型 · {connection?.models.filter(m => m.enabled).length ?? 0} 个已启用</span><span>标价以公开默认分组为准，实际扣费见使用日志</span></div>
    {notice && <p role="status" className="desktop-model-notice">{notice}</p>}
    <div className="desktop-model-list">{models.map(model => { const price = model.metadata?.price, token = prices[model.id]; return <article key={model.id}><div className="desktop-model-item-head"><span className="desktop-model-brand">{brand(model.id)}</span><span className="desktop-model-kind">{kinds[model.capability]}</span><button type="button" role="switch" aria-label={`${model.enabled ? '停用' : '启用'} ${model.name}`} aria-checked={model.enabled} className="desktop-model-switch" onClick={() => toggle(model.id, !model.enabled)}><i/></button></div><h4>{model.name}</h4><p>{model.metadata?.description || '公开目录暂未提供模型说明。'}</p><footer>{price ? <strong>¥{price.amount.toLocaleString('zh-CN', { maximumFractionDigits: 4 })}<small> / {price.unit === 'second' ? '秒' : '次'}</small></strong> : token ? <strong>¥{token.input.toFixed(2)} / ¥{token.output.toFixed(2)}<small> 输入 / 输出 · 每百万 Token</small></strong> : <span>按平台计价 · 暂无公开标价</span>}{model.metadata?.sourceUrl && <a href={model.metadata.sourceUrl} target="_blank" rel="noreferrer">价格详情 ↗</a>}</footer></article> })}</div>{!models.length && <p className="desktop-model-empty">没有符合条件的模型，试试其他关键词或更新目录。</p>}
  </section>
}
