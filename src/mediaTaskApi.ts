import { compatibleApiHeaders, endpoint, GenerationRequestError, publicImageSourceUrl, type ApiRequestSettings } from './imageApi'
import { providerFetch, withProviderDeadline } from './providerTransport'

export type AudioProtocol = 'seed' | 'seed-tts' | 'speech' | 'task' | 'minimax'
export type MediaTaskRequest = { kind: 'audio' | 'upscale'; modelKey: string; baseUrl: string; idempotencyKey: string; body: Record<string, unknown>; protocol?: AudioProtocol; taskId?: string; sourceUrl?: string; submitted?: boolean; state?: 'pending' | 'failed' | 'ready'; error?: string }
export type AudioInputs = { images: string[]; videos: string[]; audios: string[] }
export function seedAudioIssue(inputs: AudioInputs) {
  if (inputs.images.length > 1 || inputs.videos.length > 1 || inputs.audios.length > 6) return '最多使用 1 张图片、1 段视频或 6 段参考音频。'
  if (inputs.images.length && (inputs.videos.length || inputs.audios.length)) return '图片参考须单独使用；视频可搭配参考音频。'
  if ([...inputs.images, ...inputs.videos, ...inputs.audios].some(url => !publicImageSourceUrl(url))) return '参考素材需要可直接下载的公网 HTTP(S) 地址。'
}
export function upscaleInputIssue(blob: Blob, seconds: number, resolution: string, fileName = '') {
  if (!['720p', '1080p', '4k'].includes(resolution)) return '当前超分接口支持 720p、1080p、4K。'
  if (blob.size > 200 * 1024 * 1024) return '视频超分原片不能超过 200 MB。'
  if (seconds < 4 || seconds > 60 || !Number.isFinite(seconds)) return '视频超分原片时长需为 4–60 秒。'
  if (!/video\/(?:mp4|quicktime)/i.test(blob.type) && !/\.(?:mp4|mov)$/i.test(fileName)) return '当前超分接口支持 MP4 / MOV，请先转换视频格式。'
}
const taskData = (payload: Record<string, unknown>) => payload.data && typeof payload.data === 'object' ? payload.data as Record<string, unknown> : payload
const taskId = (payload: Record<string, unknown>) => String(taskData(payload).id || taskData(payload).task_id || payload.id || payload.task_id || '')
const resultUrl = (payload: Record<string, unknown>) => { const row=taskData(payload); return String(row.url || row.result_url || row.audio_url || row.video_url || '') }
const pause = (signal: AbortSignal, delay = 2000) => new Promise<void>((resolve,reject) => { const abort=()=>{clearTimeout(timer);reject(signal.reason)};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},delay);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort() })
async function json(settings: ApiRequestSettings, path: string, signal: AbortSignal, body?: Record<string, unknown>, idempotencyKey?: string) {
  const response=await providerFetch(endpoint(settings.baseUrl,path),{method:body?'POST':'GET',signal,headers:compatibleApiHeaders(settings,{'Content-Type':'application/json',...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{})}),...(body?{body:JSON.stringify(body)}:{})})
  const payload=await response.json().catch(()=>({message:`HTTP ${response.status}`})) as Record<string,unknown>
  if(!response.ok)throw new GenerationRequestError('api','媒体接口请求失败',JSON.stringify(payload),{status:response.status})
  return payload
}
async function download(url:string,signal:AbortSignal,settings:ApiRequestSettings,task:MediaTaskRequest) {
  if(!publicImageSourceUrl(url))throw new Error('接口返回的媒体地址无效')
  const paths=typeof window==='undefined'?[url]:[`/apiyi/media?url=${encodeURIComponent(url)}`,url]
  const failures:string[]=[]
  let status:number|undefined
  const host=new URL(url).hostname
  const scoped=task.body.model!=='seed-tts-3'&&/^https:\/\/(?:www\.|api\.|apigo\.)?hfsyapi\.cn(?:\/|$)/i.test(settings.baseUrl)&&/(?:^|\.)aixinai\.net$|^www\.qixinai\.net$/i.test(host)
  for(const path of paths)try{
    return await withProviderDeadline(async readSignal=>{
      const headers=path!==url&&scoped?{'X-DisyLab-Media-Authorization':`Bearer ${settings.apiKey}`} : undefined
      const response=await providerFetch(path,{signal:readSignal,headers})
      if(!response.ok){status=response.status;throw new Error(`HTTP ${response.status}`)}
      const blob=await response.blob();if(!blob.size||/text\/|application\/(?:json|problem)/i.test(blob.type))throw new Error('接口返回了错误页面，未保存为媒体');return blob
    },signal,45_000)
  }catch(error){if(signal.aborted)throw error;failures.push(`${path===url?'直连':'媒体转发'}：${error instanceof Error?error.message.replace(/https?:\/\/[^\s]+/gi,host):'连接失败'}`)}
  throw new GenerationRequestError('network',task.kind==='audio'?'配音已生成，但音频下载失败':'超分已完成，但视频下载失败',`来源：${host}。${failures.join('；')}。原任务和结果地址已保留，继续取回不会重新生成。`,{status,requestId:task.taskId,resultUrls:[url]})
}
/** Persist the immutable request before entering this function. Resumes only query/download. */
export async function runMediaTask(settings:ApiRequestSettings, initial:MediaTaskRequest, signal:AbortSignal, checkpoint:(value:MediaTaskRequest)=>Promise<void>, progress:(value:number,status:string)=>void) {
  let task={...initial},payload:Record<string,unknown>|undefined
  const save=async(patch:Partial<MediaTaskRequest>)=>{task={...task,...patch};await checkpoint(task)}
  if(task.baseUrl!==settings.baseUrl)throw new Error('任务提交时的 API 地址与当前连接不同，请恢复原连接后取回。')
  if(task.state==='failed')throw new Error('原任务已明确失败，请点击重新生成创建新任务。')
  try {
    if(task.sourceUrl){try{return {blob:await download(task.sourceUrl,signal,settings,task),sourceUrl:task.sourceUrl,task}}catch(error){if(signal.aborted||!task.taskId)throw error}}
    if(!task.taskId){
      if(task.submitted && task.kind==='upscale')throw new Error('上次超分请求未返回任务编号，请先核对服务商记录，避免重复计费。')
      if(task.submitted && task.protocol!=='seed'&&task.protocol!=='seed-tts')throw new Error('上次音频请求未返回结果，请先核对服务商记录。')
      await save({submitted:true,state:'pending',error:undefined})
      if(task.kind==='audio'&&task.protocol==='minimax'){
        const payload=await json(settings,'t2a_v2',signal,task.body,task.idempotencyKey)
        const status=payload.base_resp as {status_code?:number;status_msg?:string}|undefined
        const hex=(payload.data as {audio?:string}|undefined)?.audio
        if(status?.status_code||!hex||!/^(?:[a-f0-9]{2})+$/i.test(hex)){
          await save({state:'failed',error:status?.status_msg||'MiniMax 未返回有效音频'})
          throw new Error(task.error)
        }
        const bytes=Uint8Array.from(hex.match(/../g)!,value=>Number.parseInt(value,16))
        return {blob:new Blob([bytes],{type:'audio/mpeg'}),task}
      }
      if(task.kind==='audio'&&task.protocol==='speech'){
        const response=await providerFetch(endpoint(settings.baseUrl,'audio/speech'),{method:'POST',signal,headers:compatibleApiHeaders(settings,{'Content-Type':'application/json','Idempotency-Key':task.idempotencyKey}),body:JSON.stringify(task.body)})
        if(!response.ok)throw new GenerationRequestError('api','语音生成失败',await response.text(),{status:response.status})
        const blob=await response.blob();if(!blob.size||/json|text\//.test(blob.type))throw new Error('接口没有返回有效音频文件')
        return {blob,task}
      }
      payload=await json(settings,task.kind==='upscale'?'video/create':(task.protocol==='seed'||task.protocol==='seed-tts')?'audio/generations':'audios/generations',signal,task.body,task.idempotencyKey)
      const id=taskId(payload),url=resultUrl(payload)
      if(!id&&!url)throw new Error('接口未返回任务编号或结果地址，原请求已保留。')
      await save({taskId:id||undefined,sourceUrl:url||undefined})
    }
    let attempts=0
    for(;;){
      signal.throwIfAborted()
      if(!payload){
        try{payload=await json(settings,task.kind==='upscale'?`video/query/${encodeURIComponent(task.taskId!)}`:(task.protocol==='seed'||task.protocol==='seed-tts')?`audio/generations/${encodeURIComponent(task.taskId!)}`:`tasks/${encodeURIComponent(task.taskId!)}`,signal);attempts=0}
        catch(error){if(signal.aborted||++attempts>=3)throw error;await pause(signal,task.protocol==='seed-tts'?5000:2000);continue}
      }
      const row=taskData(payload),state=String(row.status||'processing').toLowerCase()
      if(payload.success===false||/^(failed|failure|error|cancelled|canceled|expired|rejected)$/.test(state)){await save({state:'failed',error:JSON.stringify(row.error||row.fail_reason||payload)});throw new Error(task.error||'媒体任务失败')}
      const url=resultUrl(payload)
      progress(Math.max(0,Math.min(99,Number(row.progress)||0)),state)
      if(url&&/^(completed|complete|done|success|succeeded)$/.test(state)){
        await save({sourceUrl:url});progress(100,'downloading')
        return {blob:await download(url,signal,settings,task),sourceUrl:url,task}
      }
      if(url&&!task.taskId){await save({sourceUrl:url});return {blob:await download(url,signal,settings,task),sourceUrl:url,task}}
      payload=undefined;await pause(signal,task.protocol==='seed-tts'?5000:2000)
    }
  }catch(error){await save({...(!task.taskId && !task.sourceUrl && error instanceof GenerationRequestError && error.status && error.status>=400 && error.status<500 && ![408,409,429].includes(error.status)?{state:'failed' as const}:{}),error:signal.aborted?'本地等待已停止，服务商任务可能仍在运行，可继续取回。':error instanceof Error?error.message:String(error)});throw error}
}
