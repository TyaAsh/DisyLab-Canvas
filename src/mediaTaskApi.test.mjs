import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
const data=s=>`data:text/javascript;base64,${Buffer.from(s).toString('base64')}`
const fake=data(`export class GenerationRequestError extends Error { constructor(kind,message,detail,extra={}) {super(message);Object.assign(this,{kind,detail,...extra})} } export const publicImageSourceUrl=s=>s.startsWith('https://')||s.startsWith('http://')?s:undefined;export const endpoint=(base,path)=>base+'/'+path;export const compatibleApiHeaders=(settings,headers)=>({...headers,Authorization:'Bearer '+settings.apiKey});`)
const transport=data(`export const providerFetch=(url,options)=>globalThis.fetch(url,options)`)
const source=ts.transpileModule(await readFile(new URL('./mediaTaskApi.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const {runMediaTask,seedAudioIssue,upscaleInputIssue}=await import(data(source.replace("'./imageApi'",JSON.stringify(fake)).replace("'./providerTransport'",JSON.stringify(transport))))
const settings={baseUrl:'https://fixture/v1',apiKey:'fixture-only',model:'seed-audio-1.5'}
const original=()=>({kind:'audio',protocol:'seed',modelKey:'connection::seed-audio-1.5',baseUrl:settings.baseUrl,idempotencyKey:'same-business-request',body:{model:'seed-audio-1.5',prompt:'自然朗读'}})
test('Seed Audio uses the documented singular audio endpoint and reopens the same task without another POST',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});const calls=[],saved=[]
 globalThis.fetch=async(url,options={})=>{calls.push({url,...options});return url.endsWith('.wav')?new Response(new Uint8Array([82,73,70,70]),{headers:{'content-type':'audio/wav'}}):Response.json({id:'original-id',status:'completed',url:'https://fixture/result.wav'})}
 const first=await runMediaTask(settings,original(),new AbortController().signal,async task=>saved.push(structuredClone(task)),()=>{})
 assert.equal(calls[0].url,'https://fixture/v1/audio/generations');assert.equal(calls[0].headers['Idempotency-Key'],'same-business-request');assert.equal(first.blob.type,'audio/wav')
 assert.equal(saved[0].submitted,true);assert.equal(saved[1].taskId,'original-id')
 const posts=calls.filter(call=>call.method==='POST').length
 await runMediaTask(settings,{...first.task,sourceUrl:undefined},new AbortController().signal,async()=>{},()=>{})
 assert.equal(calls.filter(call=>call.method==='POST').length,posts)
 assert.ok(calls.some(call=>call.url.endsWith('/audio/generations/original-id')))
})
test('unknown Seed Audio submission replays its original idempotency key and body; unknown upscale never resubmits',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});const calls=[]
 globalThis.fetch=async(url,options={})=>{calls.push({url,...options});return url.endsWith('.wav')?new Response('audio',{headers:{'content-type':'audio/mpeg'}}):Response.json({id:'same-id',status:'completed',url:'https://fixture/result.wav'})}
 await runMediaTask(settings,{...original(),submitted:true},new AbortController().signal,async()=>{},()=>{})
 assert.equal(calls[0].headers['Idempotency-Key'],'same-business-request');assert.deepEqual(JSON.parse(calls[0].body),original().body)
 await assert.rejects(runMediaTask(settings,{...original(),kind:'upscale',submitted:true},new AbortController().signal,async()=>{},()=>{}),/避免重复计费/)
 assert.equal(calls.filter(call=>call.method==='POST').length,1)
})
test('upscale keeps video create/query fields and a failed download retains the original result receipt',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});const calls=[],saved=[]
 globalThis.fetch=async(url,options={})=>{calls.push({url,...options});return url.endsWith('.mp4')?new Response('expired',{status:403}):Response.json({success:true,data:{id:'upscale-id',status:'completed',result_url:'https://fixture/upscale.mp4'}})}
 await assert.rejects(runMediaTask({...settings,model:'video-upscale'},{...original(),kind:'upscale',body:{model:'video-upscale',video_url:'https://fixture/source.mp4',resolution:'4k'}},new AbortController().signal,async task=>saved.push(task),()=>{}))
 assert.equal(calls[0].url,'https://fixture/v1/video/create');assert.deepEqual(JSON.parse(calls[0].body),{model:'video-upscale',video_url:'https://fixture/source.mp4',resolution:'4k'})
 assert.equal(saved.at(-1).taskId,'upscale-id');assert.equal(saved.at(-1).sourceUrl,'https://fixture/upscale.mp4')
})
test('media size, duration, resolution and mutually exclusive references fail before submitting',()=>{
 assert.match(seedAudioIssue({images:['https://fixture/1'],videos:[],audios:['https://fixture/voice']}),/图片参考须单独/)
 assert.match(seedAudioIssue({images:[],videos:[],audios:Array(7).fill('https://fixture/audio')}),/6 段/)
 assert.match(upscaleInputIssue(new Blob(['video'],{type:'video/mp4'}),3,'4k'),/4–60/)
 assert.match(upscaleInputIssue(new Blob(['video'],{type:'video/webm'}),10,'4k'),/MP4/)
 assert.match(upscaleInputIssue(new Blob(['video'],{type:'video/mp4'}),10,'2k'),/720p/)
 assert.equal(upscaleInputIssue(new Blob(['video'],{type:'video/mp4'}),10,'4k'),undefined)
})

test('native MiniMax speech sends exact narration and decodes hex while unknown submitted jobs do not resubmit',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});const calls=[]
 globalThis.fetch=async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json({data:{audio:'494433010203'},base_resp:{status_code:0},trace_id:'receipt'})}
 const settings={baseUrl:'https://api.minimaxi.com/v1',model:'speech-2.8-hd',apiKey:'fixture-only'}
 const task={...original(),baseUrl:settings.baseUrl,protocol:'minimax',body:{model:settings.model,text:'只朗读这句话',voice_setting:{voice_id:'fixture-voice'},output_format:'hex',stream:false,audio_setting:{format:'mp3'}}}
 const result=await runMediaTask(settings,task,new AbortController().signal,async()=>{},()=>{})
 assert.equal(calls[0].url,settings.baseUrl+'/t2a_v2');assert.equal(calls[0].body.text,'只朗读这句话');assert.deepEqual([...new Uint8Array(await result.blob.arrayBuffer())],[73,68,51,1,2,3])
 await assert.rejects(runMediaTask(settings,{...task,submitted:true},new AbortController().signal,async()=>{},()=>{}),/核对/)
 assert.equal(calls.length,1)
})
