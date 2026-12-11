import { useState } from 'react'
import { ArrowRight, ChevronDown, Plus, X } from 'lucide-react'
import type { RecreationPlan, RecreationSubject } from './videoRecreation'
import { AgentSelect } from './skill-ui/AgentSelect'

function SubjectReview({ subject, images, index: i, onChange, onRemove }: { subject: RecreationSubject; images: string[]; index: number; onChange: (patch: Partial<RecreationSubject>) => void; onRemove: () => void }) {
  const [expanded, setExpanded] = useState(!subject.source.trim() || !subject.target.trim() || subject.referenceImages.some(index => !images[index - 1]))
  return <article><details className="recreation-subject-details" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary aria-label={`调整替换对象 ${i + 1}：${subject.source || '未指定'} → ${subject.target || '未指定'}`}>
        <span className="recreation-subject-mapping"><strong>{subject.source || '原片中的对象'}</strong><ArrowRight size={14} aria-hidden="true"/><strong>{subject.target || '要替换的内容'}</strong></span>
        <span className="recreation-subject-adjust">{expanded ? '收起' : '调整'}<ChevronDown size={13} aria-hidden="true"/></span>
        <span className="recreation-subject-reference">{subject.referenceImages.length ? subject.referenceImages.map(index => images[index - 1] && <img key={index} src={images[index - 1]} alt={`参考图片 ${index}`}/>) : '按文字描述替换'}</span>
      </summary>
      <div className="recreation-subject-fields">
      <div className="recreation-field"><span>元素类型</span><AgentSelect ariaLabel={`替换元素 ${i + 1} 的类型`} placeholder="选择元素类型" icon={null} value={subject.kind || 'other'} variant="floating" options={[{value:'character',label:'人物 / IP'},{value:'scene',label:'场景 / 背景'},{value:'prop',label:'道具'},{value:'product',label:'产品'},{value:'other',label:'其他元素'}]} onChange={value => onChange({kind:value as RecreationSubject['kind']})}/></div>
      <label>原片中的什么？<input value={subject.source} maxLength={600} placeholder="例如：原片主角、街道背景、手里的剑" onChange={event => onChange({ source: event.target.value })}/></label>
      <label>替换成什么？<input value={subject.target} maxLength={600} placeholder="例如：我的吉祥物、雪山场景、一把铜剑" onChange={event => onChange({ target: event.target.value })}/></label>
      {images.length > 0 && <button type="button" aria-label={`对象 ${i + 1} 按文字描述`} aria-pressed={!subject.referenceImages.length} onClick={() => onChange({ referenceImages: [] })}>按文字描述{!subject.referenceImages.length ? ' · 已选' : ''}</button>}
      {images.length > 0 && <div className="recreation-identity-images" role="group" aria-label={`替换对象 ${i + 1} 的参考图片`}>{images.map((image, index) => <button type="button" key={index} aria-label={`对象 ${i + 1} 使用图片 ${index + 1}`} aria-pressed={subject.referenceImages.includes(index + 1)} onClick={() => onChange({ referenceImages: subject.referenceImages.includes(index + 1) ? subject.referenceImages.filter(value => value !== index + 1) : [...subject.referenceImages, index + 1] })}><img src={image} alt=""/><span>图片 {index + 1}{subject.referenceImages.includes(index + 1) ? ' · 已选' : ''}</span></button>)}</div>}
      <label>全程固定哪些特征？<textarea value={subject.identity} maxLength={2000} placeholder="例如：人物服饰与比例、场景布局、道具形状与材质" onChange={event => onChange({ identity: event.target.value })}/></label>
      {!subject.referenceImages.length && <small>此对象按文字描述修改，不使用其他对象的参考图。可直接继续生成预览。</small>}
      <button type="button" className="recreation-text-button" aria-label={`移除替换对象 ${i + 1}`} onClick={onRemove}><X size={13}/>移除此对象</button>
      </div>
    </details></article>
}

/** Confirm the inferred mappings first; detailed editing is optional. */
export function RecreationSubjectReview({ plan, images, onChange }: { plan: RecreationPlan; images: string[]; onChange: (plan: RecreationPlan) => void }) {
  const subjects = plan.subjects ?? []
  return <section className="recreation-subject-review" aria-label="全片统一替换设定">
    <div className="recreation-step-intro"><span>第二步</span><h3>这些内容换得对吗？</h3><p>已按你的要求整理。对应关系正确，就可以继续；需要改动时点“调整”。</p></div>
    {subjects.map((subject, i) => <SubjectReview key={subject.id} subject={subject} images={images} index={i} onChange={value => onChange({ ...plan, subjects: subjects.map(item => item.id === subject.id ? { ...item, ...value } : item) })} onRemove={() => onChange({ ...plan, subjects: subjects.filter(item => item.id !== subject.id) })}/>)}
    <button type="button" className="recreation-text-button" disabled={subjects.length >= 8} onClick={() => onChange({ ...plan, subjects: [...subjects, { id: crypto.randomUUID(), kind: 'other', source: '', target: '', identity: '', referenceImages: [] }] })}><Plus size={13}/>添加替换元素</button>
    {!subjects.length && <small>{images.length ? '请确认图片分别对应原片中的哪个主体。' : '目前只按文字描述替换。补充人物或产品图片，有助于保持外形一致。'}</small>}
  </section>
}
