// Local acceptance only. No upstream generation calls or real API credentials.
import { useDisyStore } from '../../src/store'
import { createWorkspaceProject, listWorkspaceProjects, loadWorkspaceCanvas, saveWorkspaceCanvas, saveHistoryMedia } from '../../src/localDb'
import { CATALOG_SYNC_KEY } from '../../src/providerCatalogSync'
const originFetch=window.fetch.bind(window),counter={image:0,video:0,text:0,audio:0}
const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64
const context=canvas.getContext('2d')!;context.fillStyle='#628c7a';context.fillRect(0,0,64,64)
const image=await new Promise<Blob>(resolve=>canvas.toBlob(blob=>resolve(blob!),'image/png'))
const wavBytes=new ArrayBuffer(44+32000),wavView=new DataView(wavBytes)
const letters=(offset:number,text:string)=>{for(let i=0;i<text.length;i++)wavView.setUint8(offset+i,text.charCodeAt(i))}
letters(0,'RIFF');wavView.setUint32(4,32036,true);letters(8,'WAVEfmt ');wavView.setUint32(16,16,true);wavView.setUint16(20,1,true);wavView.setUint16(22,1,true);wavView.setUint32(24,16000,true);wavView.setUint32(28,32000,true);wavView.setUint16(32,2,true);wavView.setUint16(34,16,true);letters(36,'data');wavView.setUint32(40,32000,true)
const audio=new Blob([wavBytes],{type:'audio/wav'})
const models=[{id:'seedream-5.5-3k',capability:'image'},{id:'sd-2.5-480',capability:'video'},{id:'deepseek-v4.1-flash',capability:'text'},{id:'seed-audio-1.5',capability:'audio'}]
window.fetch=async(input,init={})=>{
 const url=String(input),body=typeof init.body==='string'?init.body:''
 if(url.includes('mcp-fixture.png'))return new Response(image,{headers:{'Content-Type':'image/png'}})
 if(url.includes('mcp-fixture.webm'))return originFetch('/.local/acceptance-clip.webm')
 if(url.includes('mcp-fixture.wav'))return new Response(audio,{headers:{'Content-Type':'audio/wav'}})
 if(/\/image\/create/.test(url)){counter.image++;return Response.json({id:'mcp-image-job',status:'completed',images:[{url:'https://file.hfsyapi.cn/mcp-fixture.png'}]})}
 if(/\/image\/query/.test(url))return Response.json({id:'mcp-image-job',status:'completed',images:[{url:'https://file.hfsyapi.cn/mcp-fixture.png'}]})
 if(/\/video\/create/.test(url)){counter.video++;return Response.json({id:'mcp-video-job',status:'completed',video_url:'https://file.hfsyapi.cn/mcp-fixture.webm'})}
 if(/\/chat\/completions/.test(url)){counter.text++;return Response.json({choices:[{message:{content:'MCP 双向返回成功：已读取画布并生成文本。'}}]})}
 if(/\/audio\/generations/.test(url)){if(init.method==='POST')counter.audio++;return Response.json({success:true,data:{id:'mcp-audio-job',status:'completed',audio_url:'https://file.hfsyapi.cn/mcp-fixture.wav'}})}
 if(/\/files\/image-upload/.test(url))return Response.json({success:true,data:{url:'https://file.hfsyapi.cn/mcp-fixture.png'}})
 if(/\/models$/.test(url))return Response.json({data:models})
 if(url.includes('/api/pricing'))return Response.json({success:true,data:models.map(model=>({model_name:model.id,tags:model.capability==='image'?'图片':model.capability==='text'?'文本':'视频',enable_groups:['default'],supported_endpoint_types:['openai']}))})
 if(url.includes('/hfsy/')||url.includes('hfsyapi.cn'))throw new Error('Unmocked acceptance endpoint: '+url+' '+body.slice(0,20))
 if(/^https?:/.test(url)&&!url.startsWith(location.origin)&&!/^http:\/\/127\.0\.0\.1:\d+\/(?:pair|poll|reply|disconnect|health)/.test(url))throw new Error('Acceptance blocks all external traffic')
 return originFetch(input,init)
}
let project=(await listWorkspaceProjects()).find(project=>project.name==='MCP 本地验收')
if(!project)project=(await createWorkspaceProject('MCP 本地验收')).project
const record=await loadWorkspaceCanvas(project.activeCanvasId)
await saveHistoryMedia({id:'mcp-fixture-image',blob:image,fileName:'mcp-original.png',createdAt:new Date().toISOString()})
if(record&&!record.nodes.length)await saveWorkspaceCanvas({...record,nodes:[{id:'reference-image',type:'disy',position:{x:0,y:0},data:{kind:'upload',title:'原始图片',body:'',imageMediaId:'mcp-fixture-image',fileName:'mcp-original.png',status:'已上传'}}],edges:[]})
localStorage.setItem('disy-active-project-id',project.id)
let schedule:Record<string,number>={};try{schedule=JSON.parse(localStorage.getItem(CATALOG_SYNC_KEY)||'{}')}catch{}
schedule['mcp-fixture']=Date.now()+86400000;localStorage.setItem(CATALOG_SYNC_KEY,JSON.stringify(schedule))
useDisyStore.setState({apiConfigured:true,apiSettings:{connections:[{id:'mcp-fixture',name:'MCP 本地模拟',baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'local-fixture-only',modelsFetchedAt:new Date().toISOString(),textDefaultsVersion:3,models:models.map(model=>({...model,name:model.id,capability:model.capability as 'image'|'video'|'text'|'audio',enabled:true,manuallyEnabled:true}))}]}})
await import('../../src/main')
const output=document.createElement('output');output.id='mcp-acceptance-counts';output.style.cssText='position:fixed;bottom:4px;left:4px;z-index:99999;font-size:10px;pointer-events:none'
document.body.append(output);setInterval(()=>{output.textContent=JSON.stringify(counter)},500)
