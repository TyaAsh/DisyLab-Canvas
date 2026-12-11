import { Clock3, Info, LoaderCircle, Sparkles, Upload } from 'lucide-react'

type Comparison={state?:'pending'|'running'|'success'|'failed'|'interrupted';error?:string}

export function ImageNodePlaceholder({generating,comparison,onUpload}:{generating:boolean;comparison?:Comparison;onUpload:(file:File)=>void}) {
  if(comparison){
    const running=comparison.state==='running',failed=comparison.state==='failed',stopped=comparison.state==='interrupted'
    const label=running?'正在生成':failed?'生成失败':stopped?'本轮已停止':comparison.state==='success'?'结果暂不可预览':'等待生成'
    return <div className="comparison-image-placeholder" role="status" aria-live="polite" title={failed?comparison.error:undefined}>
      {running?<LoaderCircle size={24} className="is-spinning" aria-hidden="true"/>:failed?<Info size={24} aria-hidden="true"/>:<Clock3 size={24} aria-hidden="true"/>}
      <strong>{label}</strong>
    </div>
  }
  if(generating)return <LoaderCircle className="image-node-generation-icon is-spinning" size={24} aria-label="正在生成图片"/>
  return <div className="node-inline-upload nodrag nowheel" onPointerDown={event=>event.stopPropagation()}>
    <Sparkles size={24} strokeWidth={1.55}/><label className="node-inline-upload-button" onClick={event=>event.stopPropagation()}><Upload size={13}/>上传图片<input type="file" accept="image/*" onChange={event=>{const file=event.target.files?.[0];if(file)onUpload(file);event.target.value=''}}/></label>
  </div>
}
