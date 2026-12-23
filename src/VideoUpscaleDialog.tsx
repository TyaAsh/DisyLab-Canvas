import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { AgentSelect } from './skill-ui/AgentSelect'
import type { MediaModelOption } from './AudioCanvasNode'
export function VideoUpscaleDialog({models,name,costFor,onClose,onSettings,onConfirm}:{models:MediaModelOption[];name:string;costFor?:(key:string)=>{label:string;title:string}|null;onClose:()=>void;onSettings:()=>void;onConfirm:(key:string,resolution:'720p'|'1080p'|'4k')=>void}) {
  const ref=useRef<HTMLDialogElement>(null),[key,setKey]=useState(models[0]?.key||''),[resolution,setResolution]=useState<'720p'|'1080p'|'4k'>('1080p')
  const defaultModel=models.find(model=>model.model==='video-upscale')
  useEffect(()=>{if(defaultModel)setKey(defaultModel.key)},[defaultModel?.key])
  const cost=costFor?.(defaultModel?.key||key)
  useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close()},[])
  return <dialog ref={ref} className="video-upscale-dialog" onCancel={onClose}><header><strong>视频超分</strong><button type="button" aria-label="关闭视频超分" onClick={onClose}><X size={16}/></button></header><main><p>{name}</p><p>提升已有视频清晰度。完成后在原片旁生成连线的新视频，保留原片。</p>
    {models.length?<>{defaultModel?<p>视频超分 · video-upscale</p>:<label>超分模型与连接<AgentSelect variant="floating" appearance="media" icon={null} placeholder="请选择" ariaLabel="视频超分模型" value={key} options={models.map(model=>({value:model.key,label:model.name,detail:model.provider}))} onChange={setKey}/></label>}<label>目标清晰度<AgentSelect variant="floating" appearance="media" icon={null} placeholder="请选择" ariaLabel="超分清晰度" value={resolution} options={['720p','1080p','4k'].map(value=>({value,label:value.toUpperCase()}))} onChange={value=>setResolution(value as typeof resolution)}/></label><small>支持 MP4 / MOV，4–60 秒，最大 200 MB。提交后使用所选模型额度；可在 API 设置中添加自己的超分连接。</small></>:<p className="media-node-error" role="alert">尚未连接视频超分 API。请在 API 设置中启用 video-upscale 或你自己的兼容超分模型。</p>}
  </main><footer><button type="button" className="image-option-chip" onClick={onSettings}>配置 API</button>{cost&&<span className="generation-cost-chip" title={cost.title}>{cost.label}</span>}<button type="button" className="agent-plan-confirm" disabled={!key} onClick={()=>onConfirm(key,resolution)}>确认并开始超分</button></footer></dialog>
}
