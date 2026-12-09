import { Plus, X } from 'lucide-react'
import type { RecreationPlan, RecreationSubject } from './videoRecreation'
import { AgentSelect } from './skill-ui/AgentSelect'

/** One identity per recurring source subject, shared by the entire video. */
export function RecreationSubjectReview({ plan, images, onChange }: { plan: RecreationPlan; images: string[]; onChange: (plan: RecreationPlan) => void }) {
  const subjects = plan.subjects ?? []
  const patch = (id: string, value: Partial<RecreationSubject>) => onChange({ ...plan, subjects: subjects.map(subject => subject.id === id ? { ...subject, ...value } : subject) })
  return <section className="recreation-subject-review" aria-label="全片统一替换设定">
    <div className="recreation-brand-heading"><strong>整条视频，统一替换这些元素</strong><button type="button" disabled={subjects.length >= 8} onClick={() => onChange({ ...plan, subjects: [...subjects, { id: crypto.randomUUID(), kind: 'other', source: '', target: '', identity: '', referenceImages: [] }] })}><Plus size={13}/>添加替换元素</button></div>
    <p>每个元素可选参考图，也可只按文字修改。未提到的内容保留。</p>
    {subjects.map((subject, i) => <article key={subject.id}>
      <div className="recreation-brand-heading"><strong>替换对象 {i + 1}</strong><button type="button" aria-label={`移除替换对象 ${i + 1}`} onClick={() => onChange({ ...plan, subjects: subjects.filter(item => item.id !== subject.id) })}><X size={13}/></button></div>
      <div className="recreation-field"><span>元素类型</span><AgentSelect ariaLabel={`替换元素 ${i + 1} 的类型`} placeholder="选择元素类型" icon={null} value={subject.kind || 'other'} variant="floating" options={[{value:'character',label:'人物 / IP'},{value:'scene',label:'场景 / 背景'},{value:'prop',label:'道具'},{value:'product',label:'产品'},{value:'other',label:'其他元素'}]} onChange={value => patch(subject.id,{kind:value as RecreationSubject['kind']})}/></div>
      <label>原片中的什么？<input value={subject.source} maxLength={600} placeholder="例如：原片主角、街道背景、手里的剑" onChange={event => patch(subject.id, { source: event.target.value })}/></label>
      <label>替换成什么？<input value={subject.target} maxLength={600} placeholder="例如：我的吉祥物、雪山场景、一把铜剑" onChange={event => patch(subject.id, { target: event.target.value })}/></label>
      {images.length > 0 && <button type="button" aria-label={`对象 ${i + 1} 按文字描述`} aria-pressed={!subject.referenceImages.length} onClick={() => patch(subject.id, { referenceImages: [] })}>按文字描述{!subject.referenceImages.length ? ' · 已选' : ''}</button>}
      {images.length > 0 && <div className="recreation-identity-images" role="group" aria-label={`替换对象 ${i + 1} 的参考图片`}>{images.map((image, index) => <button type="button" key={index} aria-label={`对象 ${i + 1} 使用图片 ${index + 1}`} aria-pressed={subject.referenceImages.includes(index + 1)} onClick={() => patch(subject.id, { referenceImages: subject.referenceImages.includes(index + 1) ? subject.referenceImages.filter(value => value !== index + 1) : [...subject.referenceImages, index + 1] })}><img src={image} alt=""/><span>图片 {index + 1}{subject.referenceImages.includes(index + 1) ? ' · 已选' : ''}</span></button>)}</div>}
      <label>全程固定哪些特征？<textarea value={subject.identity} maxLength={2000} placeholder="例如：人物服饰与比例、场景布局、道具形状与材质" onChange={event => patch(subject.id, { identity: event.target.value })}/></label>
      {!subject.referenceImages.length && <small>此对象按文字描述修改，不使用其他对象的参考图。可直接继续生成预览。</small>}
    </article>)}
    {!subjects.length && <small>{images.length ? '请确认图片分别对应原片中的哪个主体。' : '目前只按文字描述替换。补充人物或产品图片，有助于保持外形一致。'}</small>}
  </section>
}
