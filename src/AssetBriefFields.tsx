import { useState } from 'react'
import { Check, Image, Layers3, LoaderCircle, Settings2, X } from 'lucide-react'
import { AssetVocabularySelect } from './AssetVocabularySelect'
import { VideoReferenceThumbnail } from './VideoReferenceThumbnail'
import { normalizeAssetTags } from './assetOrganization'
import type { AssetBrief } from './creationHistory'

type Props = {
  title: string
  preview?: string
  video?: boolean
  videoMediaId?: string
  tags?: string[]
  brief?: AssetBrief
  draft?: { value?: AssetBrief; tags?: string[] }
  onChange: (brief?: AssetBrief) => void
  onSave: (brief?: AssetBrief, tags?:string[]) => Promise<boolean>
  onTagsChange: (tags:string[])=>void
  onClose: () => void
  onPlace: () => void
}

export function AssetBriefFields(props: Props) {
  const [saving, setSaving] = useState(false)
  const value = (props.draft ? props.draft.value : props.brief) ?? { category: 'other', purpose: 'subject', preserve: '', editable: '' }
  const patch = (change: Partial<AssetBrief>) => props.onChange({ ...value, ...change })
  const save = async () => {
    setSaving(true)
    try { await props.onSave(props.draft ? props.draft.value : props.brief,props.draft?.tags??props.tags) }
    finally { setSaving(false) }
  }
  return <aside className="asset-details-panel" aria-label="素材规范">
    <header><span><Settings2 size={16} /><strong>素材规范</strong></span><button className="image-option-chip" aria-label="关闭素材规范" onClick={props.onClose}><X size={15} /></button></header>
    <div className="asset-details-content">
      <div className="asset-details-subject">
        {props.video && (props.preview||props.videoMediaId) ? <VideoReferenceThumbnail reference={{url:props.preview,mediaId:props.videoMediaId}} name={props.title}/> : props.preview ? <img src={props.preview} alt="" /> : <span><Image size={24} /></span>}
        <strong title={props.title}>{props.title}</strong>
      </div>
      <AssetVocabularySelect label="素材类型" value={value.category} options={[{value:'product',label:'产品'},{value:'character',label:'角色'},{value:'scene',label:'场景'},{value:'style',label:'风格'},{value:'other',label:'其他'}]} icon={<Layers3 size={14}/>} disabled={saving} onChange={category=>patch({category})}/>
      <AssetVocabularySelect label="参考用途" value={value.purpose} options={[{value:'subject',label:'主体外观'},{value:'style',label:'风格'},{value:'composition',label:'构图'},{value:'other',label:'其他'}]} icon={<Settings2 size={14}/>} disabled={saving} onChange={purpose=>patch({purpose})}/>
      <label>标签<input className="asset-tags-input" disabled={saving} defaultValue={(props.draft?.tags??props.tags??[]).join('，')} placeholder="例如：品牌、电商、夏季（逗号分隔）" maxLength={400} onChange={event=>props.onTagsChange(normalizeAssetTags(event.target.value))} onBlur={event=>{event.target.value=normalizeAssetTags(event.target.value).join('，')}} /></label>
      <label>必须保留<textarea disabled={saving} rows={3} maxLength={4000} value={value.preserve} placeholder="产品轮廓、标志、角色特征…" onChange={event => patch({ preserve: event.target.value })} /></label>
      <label>允许修改<textarea disabled={saving} rows={3} maxLength={4000} value={value.editable} placeholder="背景、光线、角度…" onChange={event => patch({ editable: event.target.value })} /></label>
      <p>保存后，随素材带入画布；选作参考时使用这些规范。</p>
      {(props.brief || props.draft) && <button className="asset-details-clear" disabled={saving} onClick={() => props.onChange(undefined)}>清除规范</button>}
    </div>
    <footer><span role="status">{saving ? '正在保存…' : props.draft ? '有未保存的更改' : props.brief ? '已保存' : '尚未设置'}</span>
      <button className="asset-action-button" disabled={saving || !props.draft} onClick={() => void save()}>{saving ? <LoaderCircle className="is-spinning" size={14} /> : <Check size={14} />}保存规范</button>
      <button className="asset-action-button" disabled={saving || Boolean(props.draft)} title={props.draft ? '请先保存规范' : '将此素材和已保存规范一起放入画布'} onClick={props.onPlace}><Layers3 size={14} />加入画布</button>
    </footer>
  </aside>
}
