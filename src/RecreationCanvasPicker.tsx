import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Film, Image, RefreshCw, Search } from 'lucide-react'
import { VideoReferenceThumbnail } from './VideoReferenceThumbnail'
import type { RecreationCanvasAsset } from './videoRecreationCanvas'

function ImageThumbnail({ asset, load }: { asset: RecreationCanvasAsset; load: (id: string) => Promise<Blob> }) {
  const [url, setUrl] = useState('')
  const read = useRef(load); read.current = load
  useEffect(() => {
    let active = true, objectUrl = ''
    if (!asset.mediaId) { setUrl(asset.url || ''); return }
    void read.current(asset.mediaId).then(blob => { if (active) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) } }).catch(() => { if (active) setUrl(asset.url || '') })
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [asset.mediaId, asset.url])
  return url ? <img src={url} alt="" loading="lazy" onError={() => setUrl('')}/> : <Image size={22} aria-hidden="true"/>
}

export function RecreationCanvasPicker({ kind, list, load, limit, excluded = [], onUse, onBack }: {
  kind: 'video' | 'image'; list: () => Promise<RecreationCanvasAsset[]>; load: (id: string) => Promise<Blob>; limit: number; excluded?: string[]
  onUse: (assets: RecreationCanvasAsset[]) => void; onBack: () => void
}) {
  const [assets, setAssets] = useState<RecreationCanvasAsset[]>([])
  const [selection, setSelection] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [visibleCount, setVisibleCount] = useState(24)
  const request = useRef(list); request.current = list
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    void request.current().then(items => { if (active) { setAssets(items.filter(asset => asset.kind === kind)); setSelection([]) } }).catch(err => { if (active) setError(err instanceof Error ? err.message : '画布素材读取失败') }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [kind, refresh])
  const matching = assets.filter(asset => asset.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="recreation-canvas-picker" aria-label={kind === 'video' ? '从画布选取原视频' : '从画布选取替换图片'}>
    <div className="recreation-picker-heading"><button type="button" onClick={onBack}><ArrowLeft size={14}/>返回素材</button><button type="button" disabled={loading} aria-label="刷新画布素材" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14}/></button></div>
    <div className="recreation-step-intro"><span>当前画布</span><h3>{kind === 'video' ? '选择要复刻的视频' : '选择产品或人物图片'}</h3><p>{kind === 'video' ? '选一段已有视频作为样片。' : `最多还可添加 ${limit} 张，已添加的图片会标记。`}</p></div>
    <label className="recreation-picker-search"><Search size={14}/><input aria-label="搜索画布素材" value={query} placeholder="搜索素材名称" onChange={event => { setQuery(event.target.value); setVisibleCount(24) }}/></label>
    {error && <p role="alert" className="recreation-error">{error}</p>}
    {loading ? <p role="status">正在读取画布素材…</p> : matching.length ? <div className="recreation-canvas-grid">{matching.slice(0, visibleCount).map(asset => {
      const added = excluded.includes(asset.nodeId), checked = selection.includes(asset.nodeId), full = kind === 'image' && selection.length >= limit && !checked
      return <button key={asset.nodeId} type="button" className="recreation-picker-card" aria-label={`选择${asset.name}`} aria-pressed={checked} disabled={added || full} onClick={() => setSelection(current => kind === 'video' ? [asset.nodeId] : current.includes(asset.nodeId) ? current.filter(id => id !== asset.nodeId) : [...current, asset.nodeId])}>
        <span className="recreation-picker-thumbnail">{asset.kind === 'video' ? <VideoReferenceThumbnail reference={{ mediaId: asset.mediaId, url: asset.url }} name={asset.name} lazy/> : <ImageThumbnail asset={asset} load={load}/>}<span className="recreation-picker-check">{checked || added ? <Check size={13}/> : asset.kind === 'video' ? <Film size={13}/> : <Image size={13}/>}</span></span>
        <strong title={asset.name}>{asset.name}</strong><small>{added ? '已添加' : asset.selected ? '画布中已选中' : kind === 'video' ? '原视频' : '替换图片'}</small>
      </button>
    })}</div> : <p className="recreation-picker-empty">{query ? '没有找到匹配的素材。' : kind === 'video' ? '当前画布还没有可用视频，可以返回上传。' : '当前画布还没有可用图片，可以返回上传。'}</p>}
    {matching.length > visibleCount && <button type="button" onClick={() => setVisibleCount(value => value + 24)}>显示更多素材</button>}
    <div className="recreation-picker-confirm"><span>{selection.length ? `已选择 ${selection.length} ${kind === 'video' ? '段视频' : '张图片'}` : '先选择要使用的素材'}</span><button type="button" className="is-primary" disabled={!selection.length} onClick={() => onUse(assets.filter(asset => selection.includes(asset.nodeId)))}>使用选中的{kind === 'video' ? '视频' : '图片'}</button></div>
  </section>
}
