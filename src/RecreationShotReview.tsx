import { ChevronDown, Scissors } from 'lucide-react'
import { RECREATION_LIMITS, splitRecreationShot, type RecreationFrame, type RecreationPlan, type RecreationShot } from './videoRecreation'

export function RecreationShotReview({ plan, frames, direct, onChange, onError }: { plan: RecreationPlan; frames: RecreationFrame[]; direct?: boolean; onChange: (plan: RecreationPlan) => void; onError: (message: string) => void }) {
  const patchShot = (id: string, patch: Partial<RecreationShot>) => onChange({ ...plan, shots: plan.shots.map(shot => shot.id === id ? { ...shot, ...patch } : shot) })
  return <section className="recreation-review">
    <div className="recreation-step-intro"><span>第二步</span><h3>内容这样改，可以吗？</h3><p>{plan.summary}</p></div>
    <div className="recreation-summary"><div><span>保留原视频的</span><p>{plan.preserve}</p></div><div><span>替换成你的</span><p>{plan.replace}</p></div></div>
    <p className="recreation-section-caption">{direct ? '下面是从原片读取的内容索引，不会按这些图片逐帧重绘。人物替换规则将统一用于整个视频。' : '这是整条视频的内容顺序。先确认替换内容，再查看整体画面，最后一次生成完整视频。'}</p>
    <div className="recreation-story-grid">{plan.shots.map((shot, i) => {
      const frame = frames.reduce<RecreationFrame | undefined>((nearest, candidate) => !nearest || Math.abs(candidate.time - shot.start) < Math.abs(nearest.time - shot.start) ? candidate : nearest, undefined)
      return <article key={shot.id}>
        {frame && <img src={frame.image} alt={`第 ${i + 1} 段的原视频参考画面`}/>}
        <div><h4>画面 {i + 1} <small>{shot.start.toFixed(1)}–{shot.end.toFixed(1)} 秒</small></h4><p>{shot.prompt}</p></div>
      </article>
    })}</div>
    <details className="recreation-disclosure recreation-advanced-shots"><summary><Scissors size={13} aria-hidden="true"/>高级调整 <small>可跳过</small><ChevronDown size={13}/></summary>
      <p>时间由抽样画面推断。需要时可对照原片修改；每段首尾需衔接。</p>
      <label>保留内容<textarea value={plan.preserve} onChange={event => onChange({ ...plan, preserve: event.target.value })}/></label>
      <label>替换内容<textarea value={plan.replace} onChange={event => onChange({ ...plan, replace: event.target.value })}/></label>
      <div className="recreation-shots">{plan.shots.map((shot, i) => <article key={shot.id}>
        <div className="recreation-shot-heading"><h4>第 {i + 1} 段</h4><span>{(shot.end - shot.start).toFixed(2)} 秒</span></div>
        <div className="recreation-shot-timing">
          <label>从这里开始（秒）<input type="number" step="0.01" min="0" value={Math.round(shot.start * 1000) / 1000} onChange={event => patchShot(shot.id, { start: Number(event.target.value) })}/></label>
          <label>到这里结束（秒）<input type="number" step="0.01" min="0" value={Math.round(shot.end * 1000) / 1000} onChange={event => patchShot(shot.id, { end: Number(event.target.value) })}/></label>
        </div>
        <div className="recreation-shot-actions"><button type="button" disabled={plan.shots.length >= RECREATION_LIMITS.shots} onClick={() => { try { onChange({ ...plan, shots: splitRecreationShot(plan.shots, shot.id) }) } catch (err) { onError(err instanceof Error ? err.message : String(err)) } }}><Scissors size={13}/>拆成两段</button>
          {i < plan.shots.length - 1 && <button type="button" onClick={() => {
            const shots = [...plan.shots], next = shots[i + 1]
            shots[i] = { ...shot, end: next.end, prompt: `${shot.prompt}\n${next.prompt}`, caption: [shot.caption, next.caption].filter(Boolean).join(' ') }
            shots.splice(i + 1, 1); onChange({ ...plan, shots })
          }}>与下一段合并</button>}
        </div>
        <small>原片内容：{shot.observation}</small>
        <label>镜头怎么拍<input value={shot.camera} onChange={event => patchShot(shot.id, { camera: event.target.value })}/></label>
        <label>这段画面的描述<textarea value={shot.prompt} onChange={event => patchShot(shot.id, { prompt: event.target.value })}/></label>
        <label>这段的字幕<input value={shot.caption} maxLength={200} onChange={event => patchShot(shot.id, { caption: event.target.value })}/></label>
      </article>)}</div>
    </details>
  </section>
}

