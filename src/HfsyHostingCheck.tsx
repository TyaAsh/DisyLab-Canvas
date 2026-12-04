import { useEffect, useRef, useState } from 'react'
import { Check, Copy, LoaderCircle, Upload } from 'lucide-react'
import { GenerationRequestError, uploadHfsyImageWithFallback, type HfsyHostedImage } from './imageApi'

// A generated one-pixel test image; never upload project media to test a connection.
const TEST_IMAGE='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
export function HfsyHostingCheck({baseUrl,apiKey,disabled}:{baseUrl:string;apiKey:string;disabled:boolean}) {
  const [status,setStatus]=useState(''),[result,setResult]=useState<HfsyHostedImage>(),[readable,setReadable]=useState(false),[busy,setBusy]=useState(false)
  const controller=useRef<AbortController|null>(null)
  useEffect(()=>()=>controller.current?.abort(),[])
  useEffect(()=>{controller.current?.abort();setStatus('');setResult(undefined);setReadable(false);setBusy(false)},[baseUrl,apiKey])
  const check=async()=>{
    if(busy)return
    const task=new AbortController();controller.current=task;setBusy(true);setReadable(false);setResult(undefined);setStatus('正在上传测试图到官方图床…')
    try{
      const uploaded=await uploadHfsyImageWithFallback({baseUrl,apiKey},TEST_IMAGE,task.signal,'disylab-hosting-check.png',()=>setStatus('官方暂不可用，正在验证临时备用…'))
      if(task.signal.aborted)return
      setResult(uploaded);setStatus(uploaded.hosting==='temporary'?'临时备用可用 · 链接约 4 小时有效':'官方图床上传成功，正在检查图片读取…')
    }catch(error){if(!task.signal.aborted)setStatus(error instanceof GenerationRequestError?error.detail:error instanceof Error?error.message:'图床验证失败')}
    finally{if(controller.current===task){controller.current=null;setBusy(false)}}
  }
  return <section className="hfsy-hosting-check" aria-label="HFSY 免费图床验证">
    <div><strong>免费图床</strong><small>图片优先官方，异常时使用临时备用；视频继续使用临时服务。</small></div>
    <button type="button" className="api-link-action" disabled={disabled||busy||!apiKey.trim()} onClick={()=>void check()}>{busy?<LoaderCircle size={14} className="is-spinning"/>:<Upload size={14}/>}验证免费图床</button>
    {status&&<p role="status">{readable&&<Check size={13}/>} {status}</p>}
    {result&&<><img className="hfsy-hosting-check-image" src={result.url} alt="图床测试图" onLoad={()=>{setReadable(true);setStatus(result.hosting==='temporary'?'临时备用已验证 · 图片可读取，链接约 4 小时有效':'官方图床已验证 · 上传成功且图片可读取')}} onError={()=>{setReadable(false);setStatus('上传成功，但图片地址无法读取，请稍后重试')}}/>
      <button type="button" className="api-link-action" onClick={()=>void navigator.clipboard.writeText(result.url).then(()=>setStatus('测试图链接已复制')).catch(()=>setStatus('无法复制链接'))}><Copy size={13}/>复制测试链接</button></>}
  </section>
}
