import { ArrowDown, ArrowUp, Focus, LockKeyhole, Play, Plus, Trash2, UnlockKeyhole, X } from 'lucide-react'
import { storyboardVideoNodeId, type Storyboard, type StoryboardShot } from './storyboardModel'
import { VideoReferenceThumbnail } from './VideoReferenceThumbnail'
import { AgentSelect } from './skill-ui/AgentSelect'

type Props = {
  board: Storyboard
  busy: boolean
  progress: number | null
  runningIds: ReadonlySet<string>
  availableIds: ReadonlySet<string>
  videoSources: ReadonlyMap<string, { mediaId?: string; url?: string }>
  imageSources: ReadonlyMap<string,string>
  availableMedia:{value:string;label:string;detail:string}[]
  onAddExisting:(id:string)=>void
  onChange: (id: string, patch: Partial<StoryboardShot>) => void
  onMove: (id: string, direction: -1 | 1) => void
  onRemove: (id: string) => void
  onAdd: () => void
  onSync: () => void
  onGenerate: (id: string) => void
  onContinue?: (nodeId: string) => void
  onEditVideo?: (nodeId: string) => void
  onLocate: (id: string) => void
  onCompose: () => void
  onStop: () => void
  onClose: () => void
}

export function StoryboardSequence(props: Props) {
  const ready=props.board.shots.filter(shot=>{const id=storyboardVideoNodeId(shot);return Boolean(id&&props.videoSources.has(id))}).length
  return <section className="image-node-editor storyboard-sequence-editor nodrag nowheel" aria-label="分镜序列"
    onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
    <header className="image-editor-footer"><strong>分镜 · {props.board.title}</strong><button className="image-option-chip" aria-label="关闭分镜序列" onClick={props.onClose}><X size={14} /></button></header>
    <p className="storyboard-sequence-help">从上到下就是成片顺序。已有图片、视频都能加入；图片先排镜头，再按需转视频。合成使用每个镜头的视频结果。</p>
    <ol className="storyboard-shot-list">
      {props.board.shots.map((shot, index) => {
        const targetId=storyboardVideoNodeId(shot)
        const running = Boolean(targetId&&props.runningIds.has(targetId))
        const missing = !props.availableIds.has(shot.nodeId)
        const video = targetId?props.videoSources.get(targetId):undefined
        const image=props.imageSources.get(shot.nodeId)
        return <li key={shot.id} className="storyboard-shot">
          <div className="storyboard-shot-heading"><strong title={shot.title}>镜头 {index + 1} · {shot.title}</strong><div className="storyboard-shot-tools">
            <button disabled={missing} title="在画布中定位原素材节点" aria-label={`定位镜头 ${index + 1}`} onClick={() => props.onLocate(shot.nodeId)}><Focus size={13} />定位</button>
            <button disabled={props.busy || running} title={shot.locked ? '解锁后可修改描述、时长并重新生成' : '锁定后保护此镜头，仍可调整成片顺序'} aria-label={`${shot.locked ? '解锁' : '锁定'}镜头 ${index + 1}`} aria-pressed={shot.locked} onClick={() => props.onChange(shot.id, { locked: !shot.locked })}>{shot.locked ? <LockKeyhole size={13} /> : <UnlockKeyhole size={13} />}{shot.locked ? '已锁定' : '锁定'}</button>
          </div></div>
          {video ? <button className="storyboard-shot-preview" title="定位此镜头的视频节点" aria-label={`查看镜头 ${index + 1} 的视频`} onClick={() => props.onLocate(targetId!)}>
            <VideoReferenceThumbnail reference={video} name={shot.title} lazy />
            <span><Play size={12} />已有视频</span>
          </button> : image && <button className="storyboard-shot-preview is-image" title="定位原图片，图片会作为视频参考" aria-label={`查看镜头 ${index+1} 的图片`} onClick={()=>props.onLocate(shot.nodeId)}><img src={image} alt={shot.title} loading="lazy"/><span>图片分镜 · 待转视频</span></button>}
          {missing ? <p role="status">原视频节点已移除，请解锁后移出序列。</p> : <>
            <label>镜头描述<textarea rows={2} placeholder="描述画面主体、动作、景别和镜头运动…" value={shot.prompt} disabled={props.busy || running || shot.locked} onChange={event => props.onChange(shot.id, { prompt: event.target.value })} /></label>
            <label>时长（秒）<input type="number" min={1} max={120} step="any" value={shot.seconds} disabled={props.busy || running || shot.locked} onChange={event => props.onChange(shot.id, { seconds: Number(event.target.value) })} /></label>
          </>}
          <div className="storyboard-shot-actions">
            <button disabled={props.busy || running || shot.locked || missing} title="打开此镜头，选择模型与参数后生成" onClick={() => props.onGenerate(shot.id)}><Play size={12} />{running ? '生成中' : shot.sourceKind==='image' ? targetId?'编辑视频镜头':'图片转视频' : '编辑镜头'}</button>
            {video && props.onEditVideo && <button disabled={props.busy || running || shot.locked} title="打开现有剪辑器，保留原视频版本" onClick={()=>props.onEditVideo?.(targetId!)}>剪辑</button>}
            {video && props.onContinue && <button disabled={props.busy || running} title="提取此镜尾帧，创建下一镜头草稿；确认后才生成" onClick={()=>props.onContinue?.(targetId!)}>尾帧续拍</button>}
            <button disabled={props.busy || index === 0} title="在成片中提前一位，不移动画布节点" aria-label={`镜头 ${index + 1} 前移`} onClick={() => props.onMove(shot.id, -1)}><ArrowUp size={12} />前移</button>
            <button disabled={props.busy || index === props.board.shots.length - 1} title="在成片中延后一位，不移动画布节点" aria-label={`镜头 ${index + 1} 后移`} onClick={() => props.onMove(shot.id, 1)}><ArrowDown size={12} />后移</button>
            <button disabled={props.busy || running || shot.locked} title="仅移出分镜序列，保留原视频节点" aria-label={`移出镜头 ${index + 1}`} onClick={() => props.onRemove(shot.id)}><Trash2 size={12} />移出</button>
          </div>
        </li>
      })}
    </ol>
    <AgentSelect className="storyboard-existing-select" ariaLabel="加入已有图片或视频" value="" placeholder={props.availableMedia.length?'从画布加入已有图片 / 视频…':'画布中的素材已全部加入'} options={props.availableMedia} icon={<Plus size={14}/>} variant="floating" disabled={props.busy||!props.availableMedia.length} onChange={props.onAddExisting}/>
    <p className="storyboard-ready-status" role="status">视频就绪 {ready} / {props.board.shots.length}{ready<props.board.shots.length?' · 图片镜头需先转为视频':''}</p>
    <footer className="storyboard-sequence-actions">
      <button disabled={props.busy} onClick={props.onAdd}><Plus size={13} />添加镜头</button>
      <button disabled={props.busy} title="把分组中新加入的图片或视频追加到序列末尾，不修改已有顺序" onClick={props.onSync}>同步组内素材</button>
      <button disabled={props.busy || !props.board.shots.length || ready!==props.board.shots.length} title={ready!==props.board.shots.length?'每个镜头有视频结果后即可合成':'按当前镜头顺序在本地合成'} onClick={props.onCompose}>本地合成成片</button>
      {props.busy && <button onClick={props.onStop}>停止合成{props.progress !== null ? ` · ${props.progress}%` : ''}</button>}
    </footer>
  </section>
}
