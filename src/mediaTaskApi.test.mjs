import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
const data=s=>`data:text/javascript;base64,${Buffer.from(s).toString('base64')}`
const fake=data(`export class GenerationRequestError extends Error { constructor(kind,message,detail,extra={}) {super(message);Object.assign(this,{kind,detail,...extra})} } export const publicImageSourceUrl=s=>s.startsWith('https://')||s.startsWith('http://')?s:undefined;export const endpoint=(base,path)=>base+'/'+path;export const compatibleApiHeaders=(settings,headers)=>({...headers,Authorization:'Bearer '+settings.apiKey});`)
const transport=data(ts.transpileModule(await readFile(new URL('./providerTransport.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText)
const source=ts.transpileModule(await readFile(new URL('./mediaTaskApi.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const {runMediaTask,seedAudioIssue,upscaleInputIssue}=await import(data(source.replace("'./imageApi'",JSON.stringify(fake)).replace("'./providerTransport'",JSON.stringify(transport))))
const settings={baseUrl:'https://fixture/v1',apiKey:'fixture-only',model:'seed-audio-1.5'}
const original=()=>({kind:'audio',protocol:'seed',modelKey:'connection::seed-audio-1.5',baseUrl:settings.baseUrl,idempotencyKey:'same-business-request',body:{model:'seed-audio-1.5',prompt:'自然朗读'}})

test('Seed TTS uses async generation, keeps string voice IDs and resumes without repaying',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});const calls=[]
 globalThis.fetch=async(url,options={})=>{calls.push({url,...options});return url.endsWith('.mp3')?new Response('audio',{headers:{'content-type':'audio/mpeg'}}):Response.json({id:'tts-original',status:'completed',url:'https://fixture/tts.mp3'})}
 const task={...original(),protocol:'seed-tts',body:{model:'seed-tts-3',prompt:'你好，😊！',voice_id:'7595874500562915867'}}
 const first=await runMediaTask({...settings,model:'seed-tts-3'},task,new AbortController().signal,async()=>{},()=>{})
 assert.equal(calls[0].url,'https://fixture/v1/audio/generations')
 assert.deepEqual(JSON.parse(calls[0].body),task.body)
 assert.equal(calls.find(c=>c.url.endsWith('.mp3')).headers,undefined)
 await runMediaTask(settings,{...first.task,sourceUrl:undefined},new AbortController().signal,async()=>{},()=>{})
 assert.equal(calls.filter(c=>c.method==='POST').length,1)
 assert.ok(calls.some(c=>c.url.endsWith('/audio/generations/tts-original')))
 await runMediaTask(settings,{...task,submitted:true},new AbortController().signal,async()=>{},()=>{})
 assert.equal(calls.filter(c=>c.method==='POST').at(-1).headers['Idempotency-Key'],task.idempotencyKey)
})

test('Seed TTS validates Unicode limits and bills thousand-character blocks',async()=>{
 const voices=JSON.parse(await readFile(new URL('./seedTtsVoices.json',import.meta.url),'utf8'))
 const text=ts.transpileModule(await readFile(new URL('./seedTts.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
 const helpers=await import(data(text.replace(/import voices from ['"]\.\/seedTtsVoices.json['"];?/,`const voices=${JSON.stringify(voices)};`)))
 assert.equal(voices.length,143);assert.equal(new Set(voices.map(v=>v.id)).size,143)
 assert.ok(voices.every(v=>typeof v.id==='string'&&/^\d+$/.test(v.id)))
 assert.equal(helpers.seedTtsCharacters('😊 \n'),3)
 assert.equal(helpers.seedTtsUnits('字'.repeat(1000)),1)
 assert.equal(helpers.seedTtsUnits('字'.repeat(1001)),2)
 assert.equal(helpers.seedTtsUnits('字',1500),2)
 assert.equal(helpers.seedTtsBody('😊'.repeat(10000),'7595874500562915867').voice_id,'7595874500562915867')
 assert.throws(()=>helpers.seedTtsBody('😊'.repeat(10001),'voice'),/10,000/)
 assert.throws(()=>helpers.seedTtsBody(' \n','voice'),/原文/)
 assert.throws(()=>helpers.seedTtsBody('a\u0000','voice'),/空字符/)
 assert.throws(()=>helpers.seedTtsBody('你好',''),/音色/)
})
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

test('audio download 403 preserves the audio task and explains the failed step without resubmitting',async t=>{
 const calls=[],url='https://cdn.example.test/ready.wav?secret=signed'
 t.mock.method(globalThis,'fetch',async(input,options={})=>{calls.push({url:String(input),method:options.method});if(String(input).includes('/audio/generations/'))return Response.json({status:'completed',url});return new Response('forbidden',{status:403})})
 await assert.rejects(runMediaTask(settings,{...original(),submitted:true,taskId:'original-audio',sourceUrl:url},new AbortController().signal,async()=>{},()=>{}),error=>{assert.match(error.message,/配音已生成.*音频下载失败/);assert.equal(error.status,403);assert.equal(error.requestId,'original-audio');assert.match(error.detail,/cdn.example.test/);assert.equal(error.detail.includes('secret='),false);return true})
 assert.equal(calls.some(call=>call.method==='POST'),false)
})
test('protected HFSY audio downloads scope the key to the relay and never to the direct media URL',async t=>{
 const previous=globalThis.window;globalThis.window={};t.after(()=>{if(previous===undefined)delete globalThis.window;else globalThis.window=previous})
 const url='https://www.qixinai.net/ready.wav',headers=[]
 t.mock.method(globalThis,'fetch',async(input,options={})=>{const h=new Headers(options.headers);headers.push(h);if(String(input).startsWith('/apiyi/media'))return new Response('forbidden',{status:403});assert.equal(h.has('authorization'),false);assert.equal(h.has('x-disylab-media-authorization'),false);return new Response('audio bytes',{headers:{'content-type':'audio/wav'}})})
 const r=await runMediaTask({...settings,baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'private-key'},{...original(),baseUrl:'https://www.hfsyapi.cn/v1',sourceUrl:url},new AbortController().signal,async()=>{},()=>{})
 assert.equal(await r.blob.text(),'audio bytes');assert.equal(headers[0].get('x-disylab-media-authorization'),'Bearer private-key')
})
