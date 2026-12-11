// Isolated browser acceptance fixture. All model requests below return local assets; no credentials or upstream calls.
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import { VideoRecreationDialog, type VideoRecreationHandle } from '../src/VideoRecreationDialog'
import { emptyRecreationDraft, hasRecreationContent, recreationTaskSummary, type RecreationDraft } from '../src/videoRecreation'
import { recoverRecreationMedia, type RecreationMediaCandidate } from '../src/videoRecreationRecovery'
import type { RecreationCanvasAsset } from '../src/videoRecreationCanvas'
import { reconcileRecreationGraph, type RecreationGraphNode } from '../src/videoRecreationGraph'
import { listRecreationTaskRecords, loadHistoryMedia, loadRecreationTaskRecord, loadWorkspaceCanvas, saveWorkspaceCanvas, saveHistoryMedia, saveRecreationTaskRecord } from '../src/localDb'
import '../src/styles.css'
import '../src/theme-custom.css'
import '../src/ui-v3.css'

const blobs = new Map<string, Blob>()
const counters = { image: 0, video: 0, analysis: 0, saved: 0 }
let lastRequest: Record<string, unknown> = {}
const imagePrompts: string[] = []
const generatedFixtureImages=new Map<string,string>()
let imageDownloadsReady=!new URLSearchParams(location.search).has('imageFailOnce')
let imageQueries=0
let savedGraph: {nodes:RecreationGraphNode[];edges:{id:string;source:string;target:string;type?:string;data?:Record<string,unknown>}[]}={nodes:[],edges:[]}
const persistGraph = async () => {const now=new Date().toISOString();await saveWorkspaceCanvas({id:'fixture-canvas',projectId:'fixture-project',name:'本地验收画布',...savedGraph,createdAt:now,updatedAt:now,styleReferenceName:'',promptSuffix:'',settingsLocked:false})}
const updateGraph = async (taskId:string,draft:RecreationDraft,added?:RecreationGraphNode) => {savedGraph=reconcileRecreationGraph(savedGraph,{id:taskId,origin:{projectId:'fixture-project',canvasId:'fixture-canvas'},position:{x:0,y:0},initial:draft},draft,added);await persistGraph()}
const originalFetch = window.fetch.bind(window)
const delayMs = Math.max(0, Math.min(5000, Number(new URLSearchParams(location.search).get('delay') ?? 0)))
const delay = (signal?: AbortSignal | null) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason); return }
  const abort = () => { clearTimeout(timer); reject(signal?.reason) }
  const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, delayMs)
  signal?.addEventListener('abort', abort, { once: true })
})
let clip: Blob
window.fetch = async (input, init) => {
  const url = String(input)
  if(new URLSearchParams(location.search).has('imageRecovery')){
    const remote=/task_fixture_image_(\d+)/.exec(url)
    if(remote&&(url.startsWith('/apiyi/media')||url.startsWith('https://file.hfsyapi.cn/'))){
      if(url.includes('expired'))return new Response('expired',{status:403})
      if(!imageDownloadsReady&&remote[1]==='1')return new Response('temporary CDN failure',{status:503})
      if(!generatedFixtureImages.has(remote[1])){const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const ctx=canvas.getContext('2d')!;ctx.fillStyle='#e9d4af';ctx.fillRect(0,0,640,360);ctx.fillStyle='#6a4534';ctx.fillRect(255,100,130,150);generatedFixtureImages.set(remote[1],canvas.toDataURL('image/png'))}
      return originalFetch(generatedFixtureImages.get(remote[1])!)
    }
    if(remote&&url.includes('/__recreation_fixture/')&&init?.method!=='POST'){imageQueries++;return Response.json({status:'completed',images:[{url:`https://file.hfsyapi.cn/task_fixture_image_${remote[1]}.png?signature=fresh`}]})}
  }
  if (!url.includes('/__recreation_fixture/')) return originalFetch(input, init)
  if (init?.method === 'POST') await delay(init.signal)
  if (url.endsWith('/images/edits') || url.endsWith('/images/generations')) {
    counters.image++
    imagePrompts.push(init?.body instanceof FormData ? String(init.body.get('prompt')) : JSON.parse(String(init?.body||'{}')).prompt)
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360
    const context = canvas.getContext('2d')!; context.fillStyle = '#e9d4af'; context.fillRect(0,0,640,360); context.fillStyle='#6a4534'; context.fillRect(255,100,130,150)
    const image=canvas.toDataURL('image/png');generatedFixtureImages.set(String(counters.image),image)
    return Response.json(new URLSearchParams(location.search).has('imageRecovery')?{task_id:`task_fixture_image_${counters.image}`,status:'completed',images:[{url:`https://file.hfsyapi.cn/task_fixture_image_${counters.image}.png?signature=expired`}]}:{ data: [{ url: image }] })
  }
  if (url.endsWith('/videos') && init?.method === 'POST') {
    counters.video++
    const form=init.body as FormData
    lastRequest={seconds:form.get('seconds'),mode:form.get('mode'),prompt:form.get('prompt'),videoReferences:Number(form.has('reference_video'))+form.getAll('reference_videos').length,imageReferences:form.getAll('reference_images').length}
    localStorage.setItem('fixture-last-whole-request',JSON.stringify(lastRequest))
    return Response.json({ id: `local-${counters.video}`, status: new URLSearchParams(location.search).has('pending') ? 'queued' : 'completed', video_url: `${location.origin}/__recreation_fixture/clip.webm` })
  }
  if (url.endsWith('/clip.webm')) {const request=Object.keys(lastRequest).length?lastRequest:JSON.parse(localStorage.getItem('fixture-last-whole-request')||'{}');const file=new URLSearchParams(location.search).has('wrongDuration')?'/.local/acceptance-clip.webm':new URLSearchParams(location.search).has('whole12')&&Number(request.seconds)===10?'/.local/recreation-10.webm':undefined;const result=file?await (await originalFetch(file)).blob():clip;return new Response(result, { headers: { 'content-type': result.type } })}
  if (/\/videos\/local-/.test(url)) return Response.json({ id: 'local-recovered', status: 'completed', video_url: `${location.origin}/__recreation_fixture/clip.webm` })
  throw new Error(`Unmocked fixture endpoint: ${url}`)
}
const settings = (model: string) => ({ baseUrl: `${location.origin}/__recreation_fixture/v1`, apiKey: 'local-fixture-only', model })
let saved = emptyRecreationDraft()
function Fixture() {
  const [opened, setOpened] = useState(false)
  const [initialView, setInitialView] = useState<'source' | 'shots' | 'frames'>()
  const [ready, setReady] = useState(false)
  const [report, setReport] = useState('')
  const [seed, setSeed] = useState(0)
  const [light, setLight] = useState(false)
  const [regression, setRegression] = useState<'cancel' | 'drop' | ''>('')
  const workbench = useRef<VideoRecreationHandle>(null)
  const [canvasClicks, setCanvasClicks] = useState(0)
  const [taskId, setTaskId] = useState(() => localStorage.getItem('recreation-fixture-active') || `fixture-${crypto.randomUUID()}`)
  useEffect(() => {
    let active = true
    void loadRecreationTaskRecord('fixture-project', 'fixture-canvas', taskId).then(async record => {
      if (!active || !record) return
      saved = record.draft
      const graph=await loadWorkspaceCanvas('fixture-canvas');if(graph)savedGraph={nodes:graph.nodes as RecreationGraphNode[],edges:graph.edges as typeof savedGraph.edges}
      if (saved.source?.mediaId) { const source = await loadHistoryMedia(saved.source.mediaId); if (source) { clip = source.blob; blobs.set(saved.source.mediaId, clip) } }
      if (active) setReady(true)
    })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!opened || !regression) return
    const frame = requestAnimationFrame(() => {
      if (regression === 'cancel') {
        document.querySelectorAll('dialog input[type=file]').forEach(input => input.dispatchEvent(new Event('cancel', { bubbles: true })))
        setReport(`取消选择后弹窗保持打开：${Boolean(document.querySelector('dialog[open]'))}`)
      } else {
        const transfer = new DataTransfer()
        transfer.items.add(new File([clip], '拖入原片.webm', { type: 'video/webm' }))
        const canvas=document.createElement('canvas'); canvas.width=32; canvas.height=32; canvas.getContext('2d')!.fillRect(0,0,32,32)
        canvas.toBlob(blob => {
          transfer.items.add(new File([blob!], '拖入品牌.png', { type: 'image/png' }))
          document.querySelector('dialog')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
        },'image/png')
      }
      setRegression('')
    })
    return () => cancelAnimationFrame(frame)
  }, [opened, regression])
  return <><div style={{padding:24,display:'flex',gap:16,flexWrap:'wrap',maxWidth:560}}><button onClick={async () => {
    clip = await (await originalFetch(new URLSearchParams(location.search).has('whole12')?'/.local/recreation-12.webm':'/.local/acceptance-clip.webm')).blob()
    if (!clip.size) throw new Error('Missing local fixture clip')
    const id=`fixture-${crypto.randomUUID()}`, mediaId=`source-${id}`
    blobs.set(mediaId,clip)
    await saveHistoryMedia({id:mediaId,blob:clip,fileName:'本地测试原片.webm',createdAt:new Date().toISOString()})
    const assets:RecreationCanvasAsset[]=[{nodeId:`canvas-source-${id}`,kind:'video',name:'画布上的样片.webm',mediaId,selected:true}]
    const identityImages:string[]=[]
    for(let i=1;i<=5;i++){
      const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;const ctx=canvas.getContext('2d')!;ctx.fillStyle=i%2?'#d6bea0':'#8b7865';ctx.fillRect(0,0,512,512)
      identityImages.push(canvas.toDataURL('image/png'))
      const blob=await new Promise<Blob>(resolve=>canvas.toBlob(value=>resolve(value!),'image/png')),brandId=`brand-${id}-${i}`
      blobs.set(brandId,blob);await saveHistoryMedia({id:brandId,blob,fileName:`画布产品${i}.png`,createdAt:new Date().toISOString()})
      assets.push({nodeId:`canvas-brand-${id}-${i}`,kind:'image',name:`画布产品${i}.png`,mediaId:brandId})
    }
    localStorage.setItem('fixture-canvas-assets',JSON.stringify(assets))
    savedGraph={nodes:assets.map((asset,i)=>({id:asset.nodeId,type:'disy',position:{x:-500,y:i*340},style:{width:340,height:280},data:{kind:asset.kind,title:asset.name,body:'',...(asset.kind==='video'?{videoMediaId:asset.mediaId}:{imageMediaId:asset.mediaId})}})),edges:[]};await persistGraph()
    const direct=new URLSearchParams(location.search).has('direct')
    const elementCount=new URLSearchParams(location.search).has('elements')?3:1
    saved={...emptyRecreationDraft(),referenceMode:direct?'direct':'storyboard',previewMode:new URLSearchParams(location.search).has('board')?'board':undefined,...(direct?{brandImages:identityImages.slice(0,elementCount),brandNodeIds:assets.slice(1,elementCount+1).map(asset=>asset.nodeId)}:{}),source:{mediaId,name:'本地测试原片.webm'},brief:'复刻为咖啡品牌，保留构图和节奏，替换为新的产品。',textModelKey:'text',imageModelKey:'image',videoModelKey:'video',audio:false,captions:true}
    localStorage.setItem('recreation-fixture-active',id);setTaskId(id)
    setReady(true); setOpened(true)
  }}>准备并打开本地验收</button><button disabled={!ready} onClick={()=>{if(opened)workbench.current?.reveal();else setOpened(true)}}>恢复草稿</button><button disabled={!ready} onClick={()=>{setRegression('cancel');setOpened(true)}}>验证取消选文件</button><button disabled={!ready} onClick={()=>{setRegression('drop');setOpened(true)}}>验证拖入视频和图片</button><button onClick={()=>{document.documentElement.dataset.colorAppearance=light?'dark':'light';setLight(!light)}}>切换明暗</button><button onClick={()=>setReport(JSON.stringify(counters))}>查看请求次数</button><button onClick={()=>setCanvasClicks(value=>value+1)}>在画布继续工作</button><output>画布操作次数：{canvasClicks}</output><output>{report}</output></div>
  {ready && <div style={{padding:24,display:'flex',gap:12,flexWrap:'wrap',maxWidth:540}}><button onClick={()=>setReport(JSON.stringify(Object.keys(lastRequest).length?lastRequest:JSON.parse(localStorage.getItem('fixture-last-whole-request')||'{}')))}>查看整段请求</button><button onClick={()=>setReport(JSON.stringify({reviewPreview:saved.reviewPreview,reviewNotes:saved.reviewNotes,task:saved.wholeVideo,confirmed:saved.wholeConfirmation,result:saved.result,clips:Object.keys(saved.clips).length,durationMode:saved.durationMode,durationSeconds:saved.durationSeconds}))}>查看任务检查点</button><button onClick={()=>{const shot=saved.plan?.shots.at(-1);if(!shot)return;const keyframes={...saved.keyframes,[shot.id]:{mediaId:'',signature:saved.keyframes[shot.id]?.signature||'',submitted:true}};saved={...saved,keyframes};setSeed(value=>value+1)}}>模拟末段记录中断</button><button onClick={()=>{const shot=saved.plan?.shots.at(-1);if(!shot)return;const keyframes={...saved.keyframes};delete keyframes[shot.id];saved={...saved,keyframes};localStorage.setItem(`fixture-assets:${taskId}`,JSON.stringify((JSON.parse(localStorage.getItem(`fixture-assets:${taskId}`)||'[]') as RecreationMediaCandidate[]).filter(asset=>asset.shotId!==shot.id)));setSeed(value=>value+1)}}>模拟缺失末段预览</button></div>}
  {ready && <div style={{padding:24,display:'flex',gap:12,flexWrap:'wrap',maxWidth:540}}><button onClick={()=>setReport(JSON.stringify({owner:taskId,nodes:savedGraph.nodes.map(({id,position,data})=>({id,position,data:{...data,videoRecreation:undefined}})),edges:savedGraph.edges,imagePrompts}))}>查看复刻节点</button><button onClick={async()=>{savedGraph={nodes:savedGraph.nodes.filter(node=>node.id!==taskId&&!node.data.videoRecreationPrompt),edges:savedGraph.edges.filter(edge=>!edge.id.startsWith('recreation-link-'))};await persistGraph();setReport('已模拟文本节点和连线缺失')}}>模拟文本节点缺失</button></div>}
  {ready&&<div style={{padding:24}}><button onClick={()=>{imageDownloadsReady=true;setReport('图片下载已恢复')}}>恢复图片下载</button><button onClick={()=>setReport(JSON.stringify({imageQueries,requests:counters.image,assets:saved.keyframes,graph:savedGraph.nodes.map(node=>({id:node.id,parentId:node.parentId,position:node.position,style:node.style,kind:node.data.kind,group:node.data.videoRecreationGroup,asset:node.data.videoRecreationAsset,prompt:node.data.videoRecreationPrompt}))}))}>查看图片恢复状态</button></div>}
  {ready && <button onClick={()=>{saved={...saved,wholeVideo:{mediaId:'',signature:'fixture-paid-video',submitted:true,taskId:'local-original-paid',seconds:Math.round(saved.metadata?.seconds||2),request:{prompt:'原版本已提交的请求',modelKey:'video',modelName:'本地整段视频模型',ratio:saved.ratio,resolution:saved.resolution,submittedAt:new Date().toISOString(),provenance:'submitted'}}};setInitialView(undefined);setSeed(value=>value+1)}}>模拟完整视频已提交</button>}
  {opened && <VideoRecreationDialog key={`${taskId}-${seed}`} ref={workbench} initial={saved} initialView={initialView}
    listCanvasAssets={async()=>JSON.parse(localStorage.getItem('fixture-canvas-assets')||'[]')}
    reconcileDraft={draft=>recoverRecreationMedia(draft,JSON.parse(localStorage.getItem(`fixture-assets:${taskId}`)||'[]'),async id=>Boolean(blobs.get(id)||(await loadHistoryMedia(id))),settings('gpt-image-2').baseUrl)}
    listTasks={async()=> (await listRecreationTaskRecords('fixture-project')).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(recreationTaskSummary)}
    onResumeTask={async task=>{const record=await loadRecreationTaskRecord(task.projectId,task.canvasId,task.nodeId);if(!record)throw new Error('记录丢失');saved=record.draft;setInitialView(undefined);localStorage.setItem('recreation-fixture-active',record.nodeId);setTaskId(record.nodeId)}}
    onNewTask={async(initial,view)=>{saved=initial??emptyRecreationDraft();setInitialView(view);const id=`fixture-${crypto.randomUUID()}`;localStorage.setItem('recreation-fixture-active',id);setTaskId(id)}}
    onViewPlan={async()=>{await updateGraph(taskId,saved);setReport('已定位到画布方案文本节点')}}
    textModels={[{key:'text',name:'本地视觉分析',settings:settings('fixture-text')}]}
    imageModels={new URLSearchParams(location.search).has('noImageModel')?[]:[{key:'image',name:'本地图像模型',settings:settings('gpt-image-2'),ratios:['16:9','9:16','1:1'],resolutions:['1K'],maxImages:8}]}
    videoModels={[{key:'video',name:new URLSearchParams(location.search).has('inputLimit10')?'样片限10秒的模型':'本地整段视频模型',settings:new URLSearchParams(location.search).has('inputLimit10')?{baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'local-fixture-only',model:'wan-3.0-480'}:settings('fixture-video'),whole:{ratios:['16:9','9:16','1:1'],minSeconds:1,maxSeconds:new URLSearchParams(location.search).has('max10')?10:30,resolutions:['720p'],maxImages:9,videos:1,editing:!new URLSearchParams(location.search).has('noEdit')}},...(new URLSearchParams(location.search).has('inputLimit10')?[{key:'long-reference-video',name:'兼容长样片的模型',settings:settings('fixture-video'),whole:{ratios:['16:9','9:16','1:1'],minSeconds:1,maxSeconds:30,resolutions:['720p'],maxImages:9,videos:1,editing:!new URLSearchParams(location.search).has('noEdit')}}]:[])]}
    analyze={async (_key,_prompt,_images,signal)=>{
      await delay(new URLSearchParams(location.search).has('ignoreAnalysisAbort') ? undefined : signal); signal.throwIfAborted(); counters.analysis++
      const end=saved.metadata!.seconds, count=Number(new URLSearchParams(location.search).get('shots'))===5?5:2
      return JSON.stringify({summary:'本地品牌广告',preserve:'镜头顺序与时间节奏',replace:'咖啡产品与包装',...(new URLSearchParams(location.search).has('elements')?{subjects:[{kind:'character',source:'主角',target:'吉祥物',identity:'固定橙色外形',referenceImages:[1]},{kind:'scene',source:'街道',target:'雪山',identity:'远景雪山布局',referenceImages:[2]},{kind:'prop',source:'铁剑',target:'铜剑',identity:'铜色金属剑身',referenceImages:[3]}]}:{}),shots:Array.from({length:count},(_,i)=>({start:i*end/count,end:(i+1)*end/count,observation:`原片第${i+1}段`,camera:'固定近景',prompt:`近景展示咖啡杯，画面${i+1}`,caption:'新鲜开启'}))})
    }}
    loadMedia={async id=>{const blob=blobs.get(id)??(await loadHistoryMedia(id))?.blob;if(!blob)throw new Error('素材缺失');return blob}}
    saveDraft={async draft=>{if(taskId===localStorage.getItem('recreation-fixture-active'))saved=structuredClone(draft);if(hasRecreationContent(draft))await saveRecreationTaskRecord({projectId:'fixture-project',canvasId:'fixture-canvas',canvasName:'本地验收画布',nodeId:taskId,title:draft.source?.name||'本地任务',updatedAt:draft.updatedAt||new Date().toISOString(),draft});await updateGraph(taskId,draft)}}
    saveAsset={async (blob,kind,label,signature,_url,context)=>{++counters.saved;const mediaId=`fixture-media-${crypto.randomUUID()}`,nodeId=`node-${crypto.randomUUID()}`;blobs.set(mediaId,blob);await saveHistoryMedia({id:mediaId,blob,fileName:label,createdAt:new Date().toISOString()});if(context){const key=`fixture-assets:${taskId}`;localStorage.setItem(key,JSON.stringify([...JSON.parse(localStorage.getItem(key)||'[]'),{...context,mediaId,nodeId,signature}]))}await updateGraph(taskId,saved,{id:nodeId,type:'disy',position:{x:0,y:0},style:{width:340,height:280},data:{kind,title:`视频复刻 · ${label}`,body:'',fileName:label,generationSourceNodeId:taskId,...(kind==='image'?{imageMediaId:mediaId}:{videoMediaId:mediaId}),...(context?{videoRecreationAsset:{...context,taskNodeId:taskId,signature}}:{})}});return {mediaId,nodeId,signature,request:context?.request}}}
    onClose={()=>setOpened(false)} onSettings={()=>setReport('本地验收无需配置真实模型')}/>}</>
}
createRoot(document.getElementById('root')!).render(<Fixture/> )
