import { compatibleApiHeaders, publicImageSourceUrl, resolveProviderLabel, type ApiRequestSettings } from './imageApi'
import { providerFetch } from './providerTransport'
import { readReferenceMediaMetadata, referenceMediaIssue } from './referenceMediaValidation'
export type AudioReferenceRules={minSeconds?:number;maxSeconds?:number;totalSeconds?:number;maxMB:number;types:readonly string[];count?:number;assetOnly?:boolean}
const common=['audio/mpeg','audio/wav','audio/x-wav','audio/mp4','audio/x-m4a','audio/aac','audio/ogg','audio/webm']
export function videoAudioRules(base:string,modelId:string):AudioReferenceRules|undefined {
  const model=modelId.toLowerCase(),hfsy=resolveProviderLabel(base)==='HFSY'
  if(hfsy&&/^sd-2\.6-/.test(model))return {minSeconds:3,maxSeconds:10,totalSeconds:15,maxMB:15,types:common,count:/flash/.test(model)?5:10}
  if(hfsy&&/^happywan-(?:480|720|1080)(?:-(?:fixed-)?nv)?$/.test(model))return {minSeconds:3,maxSeconds:45,totalSeconds:45,maxMB:15,types:['audio/mpeg','audio/wav','audio/x-wav'],count:10}
  if(hfsy&&/^doubao-seedance-2\./.test(model))return {minSeconds:2,maxSeconds:15,totalSeconds:15,maxMB:15,types:common,count:/2\.5/.test(model)?10:3}
  if(hfsy&&model==='sd-2.5-v2')return {minSeconds:2,maxSeconds:30,totalSeconds:30,maxMB:15,types:['audio/mpeg','audio/wav','audio/x-wav'],count:10}
  if(hfsy&&model==='wan-3.0')return {minSeconds:2,maxSeconds:30,maxMB:15,types:['audio/mpeg','audio/wav','audio/x-wav'],count:5}
  if(hfsy&&/^muse[-_]video/.test(model))return {maxMB:40,types:[...common,'audio/flac','audio/opus'],count:10}
  if(hfsy&&/^(?:sd-2|wan-3\.0|happywan|video-2\.5|minimax-h3)/.test(model))return {minSeconds:3,maxSeconds:10,totalSeconds:15,maxMB:15,types:common,count:/happywan|sd-2\.5-(?:v2|720(?:-nv|-v2)?|1080|480|4k)/.test(model)?10:/wan-3\.0|flash/.test(model)?5:/mini/.test(model)?1:3}
  if(/seedance[-_. ]*2/.test(model))return {minSeconds:2,maxSeconds:15,totalSeconds:15,maxMB:15,types:common,count:/2[.-]5/.test(model)?10:3}
  if(/minimax-h3/.test(model))return {minSeconds:3,maxSeconds:10,totalSeconds:15,maxMB:15,types:common,count:3}
}
export function audioReferenceRuleText(rules:AudioReferenceRules) {return [`最多 ${rules.count??'按模型'} 段`,rules.minSeconds!==undefined&&rules.maxSeconds!==undefined?`每段 ${rules.minSeconds}–${rules.maxSeconds} 秒`:undefined,rules.totalSeconds?`总时长 ≤ ${rules.totalSeconds} 秒`:undefined,`每段 ≤ ${rules.maxMB} MB`,rules.types.length<=3?'MP3 / WAV':'MP3 / WAV / M4A / AAC / OGG / WebM'+(rules.types.includes('audio/flac')?' / FLAC / Opus':''),rules.assetOnly?'提交前须转为已审核素材':'' ].filter(Boolean).join(' · ')}
/** A missing OS MIME type must not make dragged audio disappear. Verify bytes on import. */
export function isAudioFile(file:Pick<File,'name'|'type'>) {return file.type.startsWith('audio/')||(!file.type||file.type==='application/octet-stream')&&/\.(?:mp3|wav|wave|m4a|aac|ogg|oga|opus|flac|aiff?|aifc|weba)$/i.test(file.name)}
export async function audioMime(blob:Blob) {
  const bytes=new Uint8Array(await blob.slice(0,256).arrayBuffer()),head=String.fromCharCode(...bytes)
  if(head.startsWith('RIFF')&&head.slice(8,12)==='WAVE')return 'audio/wav'
  if(head.startsWith('ID3')||bytes[0]===255&&(bytes[1]&0xe0)===0xe0&&(bytes[1]&0x06)!==0)return 'audio/mpeg'
  if(head.startsWith('OggS'))return 'audio/ogg'
  if(head.startsWith('fLaC'))return 'audio/flac'
  if(head.slice(4,8)==='ftyp')return 'audio/mp4'
  if(bytes[0]===255&&(bytes[1]&0xf6)===0xf0)return 'audio/aac'
  if(head.startsWith('\x1aE\xdf\xa3'))return 'audio/webm'
}
export async function readAudioReference(url:string,signal:AbortSignal) {
  if(!publicImageSourceUrl(url))throw new Error('音频地址必须为可下载的公网 HTTP(S) 链接。')
  let error:unknown
  for(const path of typeof window==='undefined'?[url]:[`/apiyi/media?url=${encodeURIComponent(url)}`,url])try{const response=await providerFetch(path,{signal});if(!response.ok)throw new Error(`HTTP ${response.status}`);const blob=await response.blob();if(!blob.size)throw new Error('文件为空');return blob}catch(value){if(signal.aborted)throw value;error=value}
  throw new Error(`无法读取参考音频：${error instanceof Error?error.message:String(error)}。请检查链接是否可直接下载。`)
}
export async function validateAudioReferences(urls:string[],rules:AudioReferenceRules,signal:AbortSignal) {
  if(rules.count!==undefined&&urls.length>rules.count)throw new Error(`参考音频共 ${urls.length} 段，当前模型最多 ${rules.count} 段，请移除多余素材。`)
  let total=0
  for(const [index,url]of urls.entries()){
    if(/^asset:\/\//.test(url)){if(!rules.assetOnly)throw new Error(`音频 ${index+1}：当前模型需要公网链接，不能使用 asset://。`);continue}
    try{const blob=await readAudioReference(url,signal),type=await audioMime(blob);if(!type)throw new Error('文件不是可识别的音频，请使用符合规格的音频文件。');const metadata=await readReferenceMediaMetadata('audio',url,blob,signal);const issue=referenceMediaIssue({...metadata,bytes:blob.size,type},{maxMB:rules.maxMB,types:rules.types,seconds:rules.minSeconds!==undefined&&rules.maxSeconds!==undefined?[rules.minSeconds,rules.maxSeconds]:undefined});if(issue)throw new Error(issue);total+=metadata.duration||0}
    catch(error){throw new Error(`音频 ${index+1}：${error instanceof Error?error.message:String(error)}。请裁剪、压缩或更换素材后重试。`)}
  }
  if(rules.totalSeconds&&total>rules.totalSeconds+.001)throw new Error(`参考音频总长 ${total.toFixed(2)} 秒，当前模型合计最多 ${rules.totalSeconds} 秒，请裁剪或减少参考音频。`)
}
/** Reuse the project hosting service; custom APIs may supply a direct URL instead. */
export async function publishHfsyReferenceAudio(settings:Pick<ApiRequestSettings,'baseUrl'|'apiKey'|'authMode'>,blob:Blob,signal:AbortSignal) {
  if(resolveProviderLabel(settings.baseUrl)!=='HFSY')throw new Error('此连接不支持本地音频托管，请使用自己的公网音频链接。')
  const type=await audioMime(blob);if(!type)throw new Error('无法识别音频格式，请使用 MP3、WAV 或受支持的音频文件。')
  if(blob.size>24*1024*1024)throw new Error('本地参考音频托管最大 24 MB，请压缩或使用可下载的公网链接；提交时仍按模型的音频限制校验。')
  const url=import.meta.env?.VITE_HFSY_REFERENCE_UPLOAD_URL||'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets'
  const response=await providerFetch(url,{method:'POST',signal,headers:compatibleApiHeaders(settings,{'Content-Type':type,'X-DisyLab-HFSY-Base':settings.baseUrl}),body:blob})
  const payload=await response.json().catch(()=>({})) as {url?:string;error?:{message?:string}}
  if(!response.ok||!publicImageSourceUrl(payload.url||''))throw new Error(`音频上传失败：${payload.error?.message||`HTTP ${response.status}`}。未提交视频生成，可重试或使用公网链接。`)
  return payload.url!
}
