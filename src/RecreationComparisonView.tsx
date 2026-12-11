import { ChevronDown } from 'lucide-react'
import type { RecreationComparison } from './videoRecreationEvidence'

export function RecreationComparisonView({ report }: { report?: RecreationComparison }) {
  if (!report) return null
  return <details className="recreation-disclosure recreation-comparison">
    <summary>对照原片检查效果<ChevronDown size={13}/></summary>
    <p>左侧原片，右侧成片。按全片相同进度对齐，重点核对动作、构图和替换对象；画面变化不代表替换正确。</p>
    {report.warnings.map(warning => <p key={warning} className="recreation-notice">{warning}</p>)}
    <div className="recreation-comparison-frames">{report.frames.map((frame, i) => <div key={i}>
      <figure><img src={frame.sourceImage} alt={`原片 ${frame.sourceTime.toFixed(2)} 秒画面`}/><figcaption>原片 {frame.sourceTime.toFixed(2)} 秒{frame.reason === 'event-before' ? ' · 动作切换前' : frame.reason === 'event-after' ? ' · 动作切换后' : ''}</figcaption></figure>
      <figure><img src={frame.outputImage} alt={`成片 ${frame.outputTime.toFixed(2)} 秒画面`}/><figcaption>成片 {frame.outputTime.toFixed(2)} 秒</figcaption></figure>
    </div>)}</div>
    <p>需要调整时，写明“第几秒、哪里不对、想怎么改”，保留已经满意的部分。</p>
  </details>
}
