import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, LoaderCircle, RefreshCw, Search, Sparkles } from 'lucide-react'
import { providerFetch } from './providerTransport'
import { parseHfsySuccessRates } from './hfsyRateData'
import { buildHfsyRateGroups, frontRateModels } from './hfsyRateGroups'
import type { ApiModelConfig, ModelCapability } from './store'
import { hasVideoVendorLogo, VideoVendorLogo } from './videoVendorLogos'
import './hfsy-success-rates.css'
import { getIntlLocale, translateUi } from './i18n/core'
import { useLocale } from './i18n/react'

const ENDPOINT = '/hfsy/__root__/api/pricing/success-rates'
const kinds: { id: ModelCapability; label: string }[] = [
  { id: 'text', label: '文本' }, { id: 'image', label: '图像' },
  { id: 'video', label: '视频' }, { id: 'audio', label: '音频' },
]
let cached: { rates: Record<string, number>; at: number } | undefined

export function HfsySuccessRates({ models, baseUrl }: { models: ApiModelConfig[]; baseUrl: string }) {
  useLocale()
  const [rates, setRates] = useState<Record<string, number>>(cached?.rates ?? {})
  const [updatedAt, setUpdatedAt] = useState(cached?.at ?? 0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<ModelCapability>('text')
  const load = async (force = false) => {
    if (loading) return
    if (!force && cached && Date.now() - cached.at < 5 * 60_000) { setRates(cached.rates); setUpdatedAt(cached.at); return }
    setLoading(true); setError('')
    try {
      const response = await providerFetch(ENDPOINT, { cache: 'no-store', headers: { Accept: 'application/json', 'X-DisyLab-HFSY-Base': 'https://www.hfsyapi.cn/v1' } })
      if (!response.ok) throw new Error(`查询失败（HTTP ${response.status}）`)
      const parsed = parseHfsySuccessRates(await response.json())
      if (!Object.keys(parsed).length) throw new Error('平台未返回可用的成功率数据')
      cached = { rates: parsed, at: Date.now() }
      setRates(parsed); setUpdatedAt(cached.at)
    } catch (reason) { setError(reason instanceof Error ? reason.message : '成功率查询失败') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  const modelsByKind = useMemo(() => new Map(kinds.map(item => [item.id, frontRateModels(models, baseUrl, item.id)])), [models, baseUrl])
  const visibleModels = modelsByKind.get(kind)!
  const groups = useMemo(() => buildHfsyRateGroups(visibleModels, baseUrl, query.trim()), [visibleModels, baseUrl, query])
  const rate = (id: string) => rates[id] === undefined ? '—' : `${rates[id].toFixed(2)}%`
  return <section className="hfsy-success-rates" aria-label="HFSY 模型成功率">
    <header><div><h3>模型成功率</h3><p>按已接入的模型分类查看；系列可展开到实际型号，成功率与模型 ID 一一对应。</p></div><button type="button" disabled={loading} onClick={() => void load(true)}>{loading ? <LoaderCircle size={14} className="is-spinning"/> : <RefreshCw size={14}/>}刷新</button></header>
    <div className="hfsy-rates-tabs" role="tablist" aria-label="模型类型">{kinds.map(item => <button type="button" role="tab" key={item.id} aria-selected={kind === item.id} className={kind === item.id ? 'is-active' : ''} onClick={() => { setKind(item.id); setQuery('') }}>{item.label}<span>{modelsByKind.get(item.id)!.length}</span></button>)}</div>
    <label className="hfsy-rates-search"><Search size={14}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder={`搜索${translateUi(kinds.find(item => item.id === kind)!.label)}模型`} aria-label="搜索成功率模型"/></label>
    {error && <p role="alert" className="hfsy-rates-error">{error}</p>}
    <div className="hfsy-rates-list" role="tabpanel">{groups.map(group => <section className="hfsy-rates-group" key={group.brand}><h4>{group.brand}</h4><div className="hfsy-rates-items">{group.cards.map(card => {
      const logoName = `${group.brand} ${card.title}`
      const icon = <span className="hfsy-rates-logo">{hasVideoVendorLogo(logoName) ? <VideoVendorLogo name={logoName}/> : <Sparkles size={17}/>}</span>
      return card.rows.length > 1 ? <details className="hfsy-rates-item" key={card.key}><summary>{icon}<span className="hfsy-rates-title"><b>{card.title}</b><small>{card.subtitle}</small></span><span className="hfsy-rates-count">{card.rows.length} 个型号</span><ChevronDown size={15} className="hfsy-rates-chevron"/></summary><div className="hfsy-rates-variants">{card.rows.map(row => <div className="hfsy-rates-variant" key={row.id}><span><b>{row.label}</b><small>{row.id}</small></span><strong>{rate(row.id)}</strong><i aria-hidden="true" style={{ width: `${rates[row.id] ?? 0}%` }}/></div>)}</div></details>
        : <div className="hfsy-rates-item hfsy-rates-single" key={card.key} title={card.rows[0].id}>{icon}<span className="hfsy-rates-title"><b>{card.title}</b><small>{card.rows[0].id}</small></span><strong>{rate(card.rows[0].id)}</strong><i aria-hidden="true" style={{ width: `${rates[card.rows[0].id] ?? 0}%` }}/></div>
    })}</div></section>)}{!groups.length && <p>{visibleModels.length ? '没有匹配的模型。' : '当前类型没有已启用的模型。'}</p>}</div>
    <small>{updatedAt ? `平台数据读取于 ${new Date(updatedAt).toLocaleString(getIntlLocale())}` : loading ? '正在读取平台数据…' : '尚未取得平台数据'} · “—”表示暂无统计</small>
  </section>
}
