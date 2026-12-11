import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, History, RefreshCw, Search } from 'lucide-react'
import type { RecreationTaskSummary } from './videoRecreation'

type Props = {
  list: (scope: 'canvas' | 'project') => Promise<RecreationTaskSummary[]>
  onResume: (task: RecreationTaskSummary) => Promise<void>
  onBack: () => void
  running: boolean
}
const statusLabels: Record<RecreationTaskSummary['status'], string> = { draft: '草稿', review: '等待确认', partial: '制作未完成', pending: '有任务待处理', completed: '已完成' }

export function RecreationHistory({ list, onResume, onBack, running }: Props) {
  const [scope, setScope] = useState<'canvas' | 'project'>('canvas')
  const [filter, setFilter] = useState<'all' | 'unfinished' | 'completed'>('all')
  const [query, setQuery] = useState('')
  const [records, setRecords] = useState<RecreationTaskSummary[]>([])
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState('')
  const [error, setError] = useState('')
  const request = useRef(list); request.current = list
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    void request.current(scope).then(items => { if (active) setRecords(items) }).catch(err => { if (active) setError(err instanceof Error ? err.message : '读取复刻记录失败，请重试。') }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [scope, refresh])
  const search = query.trim().toLowerCase()
  const visible = records.filter(task => (filter === 'all' || (filter === 'completed' ? task.status === 'completed' : task.status !== 'completed'))
    && (!search || [task.title, task.sourceName, task.brief, task.canvasName].some(text => text.toLowerCase().includes(search))))
  const resume = async (task: RecreationTaskSummary) => {
    setOpening(task.nodeId); setError('')
    try { await onResume(task) } catch (err) { setError(err instanceof Error ? err.message : '恢复任务失败，请重试。') } finally { setOpening('') }
  }
  return <section className="recreation-history" aria-label="复刻记录">
    <div className="recreation-history-heading"><button type="button" onClick={onBack}><ArrowLeft size={13}/>返回上一页</button><button type="button" disabled={loading} aria-label="重新读取复刻记录" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14}/></button></div>
    <div className="recreation-step-intro"><h3>复刻记录</h3></div>
    <div className="recreation-history-tabs" role="group" aria-label="记录范围">{([{ value: 'canvas', label: '当前画布' }, { value: 'project', label: '项目历史' }] as const).map(tab => <button type="button" key={tab.value} aria-pressed={scope === tab.value} onClick={() => setScope(tab.value)}>{tab.label}</button>)}</div>
    <label className="recreation-history-search"><Search size={14}/><input aria-label="搜索复刻记录" value={query} placeholder="搜索原片、替换内容或画布名" onChange={event => setQuery(event.target.value)}/></label>
    <div className="recreation-history-filters" role="group" aria-label="记录状态">{([{ value: 'all', label: '全部' }, { value: 'unfinished', label: '未完成' }, { value: 'completed', label: '已完成' }] as const).map(option => <button type="button" key={option.value} aria-pressed={filter === option.value} onClick={() => setFilter(option.value)}>{option.label}</button>)}</div>
    {running && <p className="recreation-notice">当前任务正在制作，可以查找记录。恢复其他任务前，请先完成或停止当前制作。</p>}
    {error && <p className="recreation-error" role="alert">{error}</p>}
    {loading ? <p role="status">正在读取复刻记录…</p> : visible.length ? <div className="recreation-history-list">{visible.map(task => <article key={`${task.canvasId}:${task.nodeId}`}>
      <div className="recreation-history-record-heading">{task.preview ? <img src={task.preview} alt="原片预览"/> : <span className="recreation-history-placeholder"><History size={18}/></span>}<div><h4>{task.sourceName || task.title}</h4><small>{task.canvasName} · {statusLabels[task.status]}</small></div></div>
      <p>{task.brief || '已保存原视频，等待补充替换要求。'}</p>
      {!!task.total && <div className="recreation-history-counts"><span>预览 {task.keyframes}/{task.total}</span><span>{task.whole ? `${task.whole.seconds ?? '—'} 秒完整视频 · ${task.whole.ready ? '已完成' : task.whole.pending ? '待取回' : '待生成'}` : `旧版片段 ${task.clips}/${task.total}`}</span></div>}
      <div className="recreation-history-record-footer"><time dateTime={task.updatedAt}>{Number.isFinite(Date.parse(task.updatedAt)) ? new Date(task.updatedAt).toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '之前保存'}</time><button type="button" disabled={running || !!opening} onClick={() => void resume(task)}>{opening === task.nodeId ? '正在恢复…' : task.status === 'completed' ? '查看成片' : '恢复任务'}</button></div>
    </article>)}</div> : <p className="recreation-history-empty">{query || filter !== 'all' ? '没有找到匹配的记录，试试其他关键词或切换范围。' : scope === 'canvas' ? '当前画布暂无记录，可以到项目历史中查找。' : '这个项目还没有复刻记录。'}</p>}
  </section>
}
