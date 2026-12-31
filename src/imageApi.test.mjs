import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { onRequest as referenceAssets } from '../functions/hfsy/reference-assets.js'
import { onRequest as mediaRelay } from '../functions/apiyi/media.js'

function mockImageFileReader(t) {
  browserGlobal(t, 'FileReader', class {
    readAsDataURL(blob) {
      void blob.arrayBuffer().then(bytes => {
        this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`
        this.onload()
      })
    }
  })
}

const compile = async (file) => ts.transpileModule(await readFile(new URL(file, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const asModule = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const lifecycle = asModule(await compile('./providerLifecycle.ts'))
const { inferImageOutput, imageOutputIntent } = await import(asModule(await compile('./imageOutputIntent.ts')))
const catalog = asModule(await compile('./modelCatalog.ts'))
const families=asModule((await compile('./hfsyVideoFamilies.ts')).replace("'./modelCatalog'",JSON.stringify(catalog)))
const transport = asModule(await compile('./providerTransport.ts'))
const hfsyAccount = asModule((await compile('./hfsyAccount.ts')).replace("'./providerTransport'", JSON.stringify(transport)))
const providers = asModule(await compile('./apiProviders.ts'))
const jimeng = asModule((await compile('./jimengCli.ts')).replace("'./providerTransport'", JSON.stringify(transport)))
const { resolveDesktopProviderRequest } = await import(transport)
const referenceMediaModule = asModule(await compile('./referenceMediaValidation.ts'))
const api = await import(asModule((await compile('./imageApi.ts'))
  .replace("'./hfsyVideoFamilies'",JSON.stringify(families))
  .replace("'./hfsyAccount'", JSON.stringify(hfsyAccount))
  .replace("'./textModelPolicy'", JSON.stringify(asModule(await compile('./textModelPolicy.ts'))))
  .replace("'./referenceMediaValidation'", JSON.stringify(referenceMediaModule))
  .replace("'./providerLifecycle'", JSON.stringify(lifecycle))
  .replace("'./providerTransport'", JSON.stringify(transport))
  .replace("'./apiProviders'", JSON.stringify(providers))
  .replace("'./jimengCli'", JSON.stringify(jimeng))
  .replaceAll("'./modelCatalog'", JSON.stringify(catalog))))

const hfsyImageIds = [
  'gpt-image-2','gpt-image-2.5','gpt-image-2.5-flare','gpt-image-2.5-sunburst','gpt-image-2.6','gpt-image-2.6-flare','gpt-image-2.6-sunburst','gpt-image-2pro','gpt-image-2pro-4k',
  'nano-banana-2','nano-banana-2.1','nano-banana-3','nano-banana-3-8k','nano-banana-pro',
  'seedream-5.0-pro','seedream-5.5','seedream-5.5-1.5k','seedream-5.5-2k','seedream-5.5-3k',
  'gemini-3-pro-image-preview','gemini-3.1-flash-image-preview','mj_imagine','mj_blend',
]

test('server relay supplies overseas prices while local networking stays domestic and public requests omit credentials',async t=>{
 const row=(model_name,tags,model_price)=>({model_name,tags,quota_type:1,model_price,enable_groups:['default'],supported_endpoint_types:['openai']})
 const seen=[]
 t.mock.method(globalThis,'fetch',async(url,init={})=>{
   const source=String(url),headers=new Headers(init.headers); seen.push(source)
   if(source.endsWith('/models'))return Response.json({data:['seedream-5.5-2k','gpt-image-2.6','nano-banana-3','unpriced-image','Doubao-Seedance-2.0'].map(id=>({id}))})
   assert.equal(headers.has('Authorization'),false);assert.equal(headers.has('Cookie'),false)
   return Response.json({success:true,data:source.startsWith('https://disylab.pages.dev/')
     ? [row('gpt-image-2.6','图片',.02),row('nano-banana-3','图片',.1),row('seedream-5.5-2k','图片',9)]
     : [row('seedream-5.5-2k','图片',.2)]})
 })
 const models=await api.fetchRemoteModels({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'must-not-reach-public-pricing'})
 assert.deepEqual(models.map(m=>m.id),['gpt-image-2.6','nano-banana-3','seedream-5.5-2k'])
 assert.equal(models.find(m=>m.id==='gpt-image-2.6').metadata.price.amount,.02)
 assert.equal(models.find(m=>m.id==='seedream-5.5-2k').metadata.price.amount,.2)
  assert.ok(seen.includes('https://disylab.pages.dev/hfsy/__root__/api/pricing'))
})

test('account-authorized text families do not require a local media snapshot entry', async t => {
  let ids = ['gpt-6.2-sol','claude-sonnet-5-5','gemini-4-neon','glm-5.3-flash']
  t.mock.method(globalThis, 'fetch', async url => String(url).endsWith('/models')
    ? Response.json({ data: ids.map(id => ({ id })) })
    : Response.json({ success: true, data: [{ model_name: 'deepseek-v4-pro', tags: '文本', enable_groups: ['default'], supported_endpoint_types: ['openai'] }] }))
  const settings = {baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'fixture'}
  const rows = await api.fetchRemoteModels(settings)
  assert.deepEqual(rows.map(m => m.id).sort(), [...ids].sort())
  assert.ok(rows.every(m => m.capability === 'text'))
  ids = ['gemini-4-neon']
  assert.deepEqual((await api.fetchRemoteModels(settings)).map(m => m.id), ids)
})

test('account-authorized Muse routes survive domestic pricing omissions and an unavailable overseas relay', async t => {
  const museIds = ['muse-video-2.0','muse-video-2.0-edit','muse-video-2.0-extend']
  let accountIds = [...museIds, 'wan-3.0-720', 'unreviewed-video']
  let authenticated = true
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const source = String(url), headers = new Headers(init.headers)
    if (source.endsWith('/models')) {
      assert.equal(headers.get('authorization'), 'Bearer fixture-key')
      return authenticated ? Response.json({ data: accountIds.map(id => ({ id })) }) : new Response('Unauthorized', { status: 401 })
    }
    assert.equal(headers.has('authorization'), false)
    if (source.startsWith('https://disylab.pages.dev/')) throw new TypeError('Relay unavailable')
    return Response.json({ success: true, data: [{ model_name: 'wan-3.0-720', tags: '视频', enable_groups: ['default'], supported_endpoint_types: ['video'], quota_type: 1, model_price: .35, price_per_second_display: true }] })
  })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'fixture-key' }
  const rows = await api.fetchRemoteModels(settings)
  assert.deepEqual(rows.map(model => model.id).sort(), [...museIds, 'wan-3.0-720'].sort())
  for (const id of museIds) {
    const model = rows.find(model => model.id === id)
    assert.equal(model.capability, 'video')
    assert.deepEqual(model.metadata.price, { amount: .04, currency: 'CNY', unit: 'second' })
  }
  accountIds = [museIds[0], 'wan-3.0-720']
  assert.deepEqual((await api.fetchRemoteModels(settings)).map(model => model.id).sort(), accountIds.sort())
  authenticated = false
  await assert.rejects(api.fetchRemoteModels(settings), /Unauthorized/)
})

test('documented images require prices and account access; missing prices stay hidden', async t => {
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock'}
  let accountIds=hfsyImageIds, priced=true
  t.mock.method(globalThis,'fetch',async url=>String(url).endsWith('/models')
    ? Response.json({data:[...accountIds.map(id=>({id})),{id:'undocumented-image'},{id:'mj_action'},{id:'mj_describe'}]})
    : Response.json({success:true,data:hfsyImageIds.map(model_name=>({model_name,tags:'图片',enable_groups:['default'],supported_endpoint_types:['openai'],...(priced?{quota_type:1,model_price:0.07}: {})}))}) )
  const rows=await api.fetchRemoteModels(settings)
  assert.deepEqual(rows.map(x=>x.id).sort(),[...hfsyImageIds].sort())
  assert.ok(rows.every(x=>x.capability==='image'&&api.getHfsyImageCapabilities(settings.baseUrl,x.id)))
  assert.equal(rows.find(x=>x.id==='gpt-image-2.6').metadata.price.amount,0.07)
  accountIds=['gpt-image-2.6','nano-banana-3']
  assert.deepEqual((await api.fetchRemoteModels(settings)).map(x=>x.id),accountIds)
  priced=false
  assert.deepEqual(await api.fetchRemoteModels(settings),[])
})

test('all documented image generators submit using the native HFSY image endpoint',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',async (url,init={})=>{
    requests.push({url:String(url),body:JSON.parse(init.body)})
    return Response.json({id:'image-task',status:'completed',images:[{url:'https://cdn.example.test/output.png'}]})
  })
  for(const model of hfsyImageIds) {
    await api.generateRemoteImages({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model},{prompt:'draw',count:1,aspectRatio:'1:1'})
    assert.equal(requests.at(-1).url,'https://www.hfsyapi.cn/v1/image/create')
    assert.equal(requests.at(-1).body.model,model)
    assert.equal(requests.at(-1).body.prompt,'draw')
  }
  const count=requests.length
  await assert.rejects(api.generateRemoteImages({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'mj_imagine'},{prompt:'长'.repeat(1025),count:1}),/图片参数不符合/)
  assert.equal(requests.length,count)
})

test('provider labels tolerate unfinished drafts while requests retain address validation', async () => {
  for (const draft of ['', ' ', '://', 'not a url']) assert.doesNotThrow(() => api.resolveProviderLabel(draft))
  await assert.rejects(api.fetchRemoteModels({baseUrl:'',apiKey:'mock'}), /接口地址不能为空/)
})

test('SD 2.6 normal, Flash and NV use native reference arrays and enforce reviewed limits', async t => {
  const baseUrl='https://www.hfsyapi.cn/v1', bodies=[]
  t.mock.method(globalThis,'fetch',async (_url, init={}) => {
    if(init.method==='POST') { bodies.push(JSON.parse(init.body)); return Response.json({id:'sd26-task',status:'completed',result_url:'https://cdn.example.test/sd26.mp4'}) }
    return new Response('video',{headers:{'Content-Type':'video/mp4'}})
  })
  for(const model of ['sd-2.6-720','sd-2.6-1080','sd-2.6-4k','sd-2.6-flash-720-fixed','sd-2.6-flash-1080','sd-2.6-720-nv','sd-2.6-flash-1080-nv']) {
    const settings={baseUrl,apiKey:'mock',model}, nv=model.endsWith('-nv'), flash=model.includes('flash')
    const options={prompt:'@image1 小船经过水面',seconds:30,size:'16:9',mode:'all_reference',referenceImages:['https://cdn.example.test/a.png'],referenceAudios:['https://cdn.example.test/a.mp3'],...(!nv?{referenceVideos:['https://cdn.example.test/a.mp4']}: {})}
    const limits=api.hfsyVideoLimits(model), rules=api.videoReferenceRules(baseUrl,model)
    assert.equal(limits.images,flash?10:30); assert.equal(limits.videos,nv?0:flash?5:10); assert.equal(limits.audios,flash?5:10); assert.equal(limits.prompt,15000)
    assert.equal(rules.frames,false); assert.equal(rules.totals.maxImageBytes,200*1024**2); assert.equal(rules.totals.maxVideoSeconds,15)
    assert.equal(api.videoEditingCapabilities(baseUrl,model).supported,false)
    await api.generateRemoteVideo(settings,options)
    assert.deepEqual(bodies.at(-1),{model,prompt:options.prompt,duration:30,ratio:'16:9',orientation:'landscape',images:options.referenceImages,audios:options.referenceAudios,...(!nv?{videos:options.referenceVideos}: {})})
    const count=bodies.length
    for(const patch of [{seconds:31},{prompt:'长'.repeat(15001)},{mode:'first_last_frame',firstFrame:options.referenceImages[0],lastFrame:options.referenceImages[0]},...(nv?[{referenceVideos:['https://cdn.example.test/a.mp4']}]:[])]) await assert.rejects(api.generateRemoteVideo(settings,{...options,...patch}))
    assert.equal(bodies.length,count)
  }
})

test('HFSY excluded Seedance models cannot submit, but existing tasks remain retrievable',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async (url,init={})=>{
    calls.push([String(url),init.method??'GET'])
    if(String(url).includes('/video/query'))return Response.json({data:{id:'old-task',status:'completed',result_url:'https://cdn.example.test/old.mp4'}})
    return new Response('video',{headers:{'Content-Type':'video/mp4'}})
  })
  for(const model of ['Doubao-Seedance-2.0','Doubao-Seedance-2.0-fast','Doubao-Seedance-2.0-mini','Doubao-Seedance-2.5']) {
    const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model}
    await assert.rejects(api.generateRemoteVideo(settings,{prompt:'x',seconds:5,size:'16:9'}),/此模型已移除/)
    await api.recoverGeneratedVideoTask(settings,'old-task')
  }
  assert.equal(calls.some(([,method])=>method==='POST'),false)
})

test('HFSY admits reviewed pricing or documented images only when present in the authenticated account', async t => {
  const seen=[]
  t.mock.method(globalThis,'fetch',async url=>{
    seen.push(String(url))
    if(String(url).endsWith('/models'))return Response.json({data:[{id:'kling-4.5-480'},{id:'MiniMax-M4'},{id:'sd-2.5-480-fixed'},{id:'sd-2.5-1080-final'},{id:'sd-2.5-flash-720'},{id:'gpt-image-2'}]})
    return Response.json({success:true,data:[['kling-4.5-480','视频',.24,true],['MiniMax-M4','文本',0,false],['sd-2.5-480-fixed','视频',4.5,false],['sd-2.5-1080-final','视频',1.4,true],['public-only','视频',1,false]].map(([model_name,tags,model_price,price_per_second_display])=>({model_name,tags,quota_type:1,model_price,price_per_second_display,enable_groups:['default'],supported_endpoint_types:['openai']}))})
  })
  const models=await api.fetchRemoteModels({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock'})
  assert.deepEqual(models.map(x=>x.id).sort(),['kling-4.5-480','MiniMax-M4','sd-2.5-480-fixed','sd-2.5-1080-final'].sort())
  assert.equal(models.find(x=>x.id==='MiniMax-M4').capability,'text')
  assert.equal(models.find(x=>x.id==='kling-4.5-480').metadata.price.amount,.24)
  assert.equal(models.find(x=>x.id==='sd-2.5-480-fixed').metadata.price.unit,'request')
  assert.equal(models.some(x=>x.id==='sd-2.5-flash-720'),false)
  assert.ok(seen.includes('https://www.hfsyapi.cn/v1/models'))
})

test('HFSY Kling 4.5 distinguishes prompt and exclusive frame request schemas',async t=>{
  const bodies=[]
  t.mock.method(globalThis,'fetch',async(_url,init={})=>{
    if(init.method==='POST'){bodies.push(JSON.parse(init.body));return Response.json({id:'kling-task',status:'completed',result_url:'https://cdn.example.test/kling.mp4'})}
    return new Response('video',{headers:{'Content-Type':'video/mp4'}})
  })
  for(const tier of ['480','1080']){
    const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'kling-4.5-'+tier}
    const options={prompt:'小船经过水面',seconds:45,size:'16:9',aspectRatio:'16:9',resolution:'720p',mode:'text2video'}
    await api.generateRemoteVideo(settings,options)
    assert.deepEqual(bodies.at(-1),{model:settings.model,prompt:options.prompt,duration:45,function_mode:'prompt',resolution:tier+'p',ratio:'16:9'})
    await api.generateRemoteVideo(settings,{...options,mode:'first_last_frame',firstFrame:'https://cdn.example.test/a.png',lastFrame:'https://cdn.example.test/b.png'})
    assert.deepEqual(bodies.at(-1),{model:settings.model,prompt:options.prompt,duration:45,start_image_url:'https://cdn.example.test/a.png',end_image_url:'https://cdn.example.test/b.png'})
    const count=bodies.length
    for(const patch of [{seconds:46},{mode:'image_reference',referenceImages:['https://cdn.example.test/a.png']},{referenceAudios:['https://cdn.example.test/a.mp3']}])await assert.rejects(api.generateRemoteVideo(settings,{...options,...patch}))
    assert.equal(bodies.length,count)
    assert.match(api.videoModeLimits(settings.baseUrl,settings.model,'all_reference').unsupported,/不支持/)
  }
})

test('all 32 grouped HFSY routes submit the selected real ID and NV never accepts reference videos',async t=>{
 const {HFSY_VIDEO_FAMILIES,resolveHfsyVideoChoice}=await import(families)
 const connection={id:'mock-connection',baseUrl:'https://www.hfsyapi.cn/v1'}
 const choices=HFSY_VIDEO_FAMILIES.flatMap(family=>family.variants.map(variant=>({connection,model:{id:variant.id,name:variant.id,capability:'video',enabled:true}})))
 const bodies=[]
 t.mock.method(globalThis,'fetch',async(_url,init={})=>{
  if(init.method==='POST'){bodies.push(JSON.parse(init.body));return Response.json({id:'fixture-task',status:'completed',result_url:'https://cdn.example.test/result.mp4'})}
  return new Response('video',{headers:{'Content-Type':'video/mp4'}})
 })
 for(const family of HFSY_VIDEO_FAMILIES){
  const first=choices.find(choice=>choice.model.id===family.variants[0].id)
  for(const variant of family.variants){
   const choice=resolveHfsyVideoChoice(choices,first,variant.resolution,variant.scope,variant.billing)
   const settings={baseUrl:connection.baseUrl,apiKey:'fixture-key',model:choice.model.id}
   const options={prompt:'小船经过水面',seconds:api.hfsyVideoLimits(choice.model.id).minSeconds,size:'16:9',aspectRatio:'16:9',resolution:variant.resolution,mode:variant.id==='minimax-h3'?'all_reference':'text2video',...(variant.id==='minimax-h3'?{referenceImages:['https://cdn.example.test/a.png']}:/^muse-video-2\.0-(?:edit|extend)$/.test(variant.id)?{mode:'all_reference',referenceVideos:['https://cdn.example.test/a.mp4']}:{})}
   await api.generateRemoteVideo(settings,options);assert.equal(bodies.at(-1).model,variant.id)
   if(variant.scope){
    const mixed={...options,mode:'all_reference',referenceImages:['https://cdn.example.test/a.png'],referenceVideos:['https://cdn.example.test/a.mp4'],referenceAudios:['https://cdn.example.test/a.mp3']}
    if(variant.scope==='with-video'){await api.generateRemoteVideo(settings,mixed);assert.deepEqual(bodies.at(-1).videos,mixed.referenceVideos)}
    else{const before=bodies.length;await assert.rejects(api.generateRemoteVideo(settings,mixed));assert.equal(bodies.length,before)}
   }
  }
 }
})

test('HappyWan both reference ranges submit exclusive first/last-frame fields at every resolution',async t=>{
 const bodies=[]
 t.mock.method(globalThis,'fetch',async(_url,init={})=>{
  if(init.method==='POST'){bodies.push(JSON.parse(init.body));return Response.json({id:'happy-frame-task',status:'completed',result_url:'https://cdn.example.test/happy.mp4'})}
  return new Response('video',{headers:{'Content-Type':'video/mp4'}})
 })
 for(const tier of ['480','720','1080'])for(const suffix of ['','-nv']){
  const model='happywan-'+tier+suffix,settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'fixture-key',model}
  await api.generateRemoteVideo(settings,{prompt:'小船经过水面',seconds:4,size:'16:9',aspectRatio:'auto',resolution:tier+'p',mode:'first_last_frame',firstFrame:'https://cdn.example.test/a.png',lastFrame:'https://cdn.example.test/b.png'})
  assert.deepEqual(bodies.at(-1),{model,prompt:'小船经过水面',duration:4,start_image_url:'https://cdn.example.test/a.png',end_image_url:'https://cdn.example.test/b.png'})
 }
})

test('HFSY SD fixed and draft use the documented reference and first-frame fields',async t=>{
  const bodies=[]
  t.mock.method(globalThis,'fetch',async(_url,init={})=>{
    if(init.method==='POST'){bodies.push(JSON.parse(init.body));return Response.json({id:'sd-task',status:'completed',result_url:'https://cdn.example.test/sd.mp4'})}
    return new Response('video',{headers:{'Content-Type':'video/mp4'}})
  })
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'sd-2.5-480-draft'}
  const options={prompt:'沿用参考运动',seconds:6,size:'16:9',mode:'all_reference',referenceImages:['https://cdn.example.test/a.png'],referenceVideos:['https://cdn.example.test/a.mp4'],referenceAudios:['https://cdn.example.test/a.mp3']}
  await api.generateRemoteVideo(settings,options)
  assert.deepEqual(bodies[0],{model:settings.model,prompt:options.prompt,duration:6,ratio:'16:9',resolution:'480p',image_urls:options.referenceImages,video_urls:options.referenceVideos,audio_urls:options.referenceAudios})
  await api.generateRemoteVideo({...settings,model:'sd-2.5-480-fixed'},{prompt:'小船',seconds:6,size:'16:9',mode:'image2video',firstFrame:options.referenceImages[0]})
  assert.deepEqual(bodies[1],{model:'sd-2.5-480-fixed',prompt:'小船',duration:6,start_image_url:options.referenceImages[0]})
})

test('HFSY NV variants reject reference videos before submission and keep explicit edit support separate',async t=>{
  let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;throw new Error('must not submit')})
  for(const model of ['sd-2.5-480-nv','sd-2.5-720-nv','sd-2.5-1080-nv','sd-2.5-4k-nv','sd-2.5-480-fixed-nv','happywan-480-nv','happywan-720-nv','happywan-1080-nv']){
    assert.equal(api.hfsyVideoLimits(model).videos,0)
    await assert.rejects(api.generateRemoteVideo({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model},{prompt:'动作',seconds:6,size:'16:9',mode:'all_reference',referenceVideos:['https://cdn.example.test/ref.mp4']}),error=>/不支持视频参考/.test(error.detail))
  }
  assert.equal(requests,0)
  assert.equal(api.videoEditingCapabilities('https://www.hfsyapi.cn/v1','sd-2.5-1080-nv').supported,true)
  assert.equal(api.videoEditingCapabilities('https://www.hfsyapi.cn/v1','sd-2.5-1080-final').supported,false)
})

test('HFSY final resolves the sample receipt and submits only draft_task_id plus actual duration once',async t=>{
  const calls=[],accepted=[]
  t.mock.method(globalThis,'fetch',async(url,init={})=>{
    calls.push({url:String(url),body:init.body&&JSON.parse(init.body)})
    if(String(url).includes('video/query?id=sample-query-id'))return Response.json({success:true,data:{status:'completed',draft_task_id:'real-draft-id',duration:10,draft_expires_at:Math.floor(Date.now()/1000)+60}})
    if(init.method==='POST')return Response.json({id:'new-final-id',status:'completed',result_url:'https://cdn.example.test/final.mp4'})
    return new Response('video',{headers:{'Content-Type':'video/mp4'}})
  })
  const result=await api.generateRemoteVideo({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'sd-2.5-1080-final'},{prompt:'must not send',seconds:4,size:'9:16',resolution:'4k',hfsyDraftSourceTaskId:'sample-query-id',onTaskId:id=>accepted.push(id)})
  assert.equal(calls[0].url,'https://www.hfsyapi.cn/v1/video/query?id=sample-query-id')
  assert.deepEqual(calls.filter(x=>x.body).map(x=>x.body),[{model:'sd-2.5-1080-final',draft_task_id:'real-draft-id',duration:10}])
  assert.deepEqual(accepted,['new-final-id']);assert.equal(result.taskId,'new-final-id');assert.equal(result.duration,10)
})

test('HFSY final never creates a paid job for incomplete, failed, expired or cancelled samples',async t=>{
  let receipt,creates=0
  t.mock.method(globalThis,'fetch',async(_url,init={})=>{if(init.method==='POST'){creates++;throw new Error('must not create')}return Response.json(receipt)})
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'sd-2.5-1080-final'},options={prompt:'',seconds:4,size:'16:9',hfsyDraftSourceTaskId:'sample-id'}
  for(receipt of [
    {success:true,data:{status:'in_progress'}},
    {success:false,message:'channel unavailable'},
    {success:true,data:{status:'completed',id:'query-id',duration:10}},
    {success:true,data:{status:'completed',draft_task_id:'draft-id',duration:'10'}},
    {success:true,data:{status:'completed',draft_task_id:'draft-id',duration:10,draft_expires_at:1}},
  ])await assert.rejects(api.generateRemoteVideo(settings,options))
  const controller=new AbortController();controller.abort()
  await assert.rejects(api.generateRemoteVideo(settings,{...options,signal:controller.signal}),{name:'AbortError'})
  assert.equal(creates,0)
})

test('HFSY WAN 3.0 rejects unverified wide ratios before any paid request and retains verified ratios', async (t) => {
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init={})=>{
    calls.push({url:String(url),body:init.body&&JSON.parse(init.body)})
    return init.method==='POST'?Response.json({id:'mock-wan',status:'completed',result_url:'https://cdn.example.test/mock.mp4'}):new Response('mock video',{headers:{'content-type':'video/mp4'}})
  })
  for(const model of ['wan-3.0','wan-3.0-480','wan-3.0-720','wan-3.0-1080','wan-3.0-480-tehui']){
    assert.deepEqual(api.hfsyVideoLimits(model).ratios,['16:9','9:16','1:1'])
    for(const aspectRatio of ['21:9','4:3','3:4'])for(const mode of ['text2video','image2video','first_last_frame','all_reference']){
      const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model}
      const options={prompt:'test',seconds:2,size:'1680x720',aspectRatio,mode,firstFrame:mode==='image2video'||mode==='first_last_frame'?'https://cdn.example.test/first.png':undefined,lastFrame:mode==='first_last_frame'?'https://cdn.example.test/last.png':undefined,referenceVideo:mode==='all_reference'||mode==='video_edit'?'https://cdn.example.test/ref.mp4':undefined}
      await assert.rejects(api.generateRemoteVideo(settings,options),error=>error.code==='invalid_aspect_ratio'&&error.detail.includes('视频生成尚未提交'))
    }
  }
  assert.equal(calls.length,0)
  for(const aspectRatio of ['16:9','9:16','1:1']){
    await api.generateRemoteVideo({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'wan-3.0-720'},{prompt:'test',seconds:2,size:'1280x720',aspectRatio,mode:'text2video'})
    assert.equal(calls.at(-2).body.ratio,aspectRatio)
  }
  assert.ok(api.getGrsaiVideoCapabilities('https://grsaiapi.com/v1','wan-3.0').ratios.includes('21:9'))
})

test('HFSY unsupported-ratio receipts preserve the original task and explain the actual restriction',async(t)=>{
  let requests=0
  t.mock.method(globalThis,'fetch',async()=>{requests++;throw Error('must not submit')})
  const reason=JSON.stringify({code:'invalid_aspect_ratio',message:'该模型仅支持画面比例 16:9、9:16、1:1',data:null})
  const task={success:true,data:{id:'original-paid-task',status:'failed',fail_reason:reason}}
  await assert.rejects(api.resumeHfsyVideoTask({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'wan-3.0-720'},'original-paid-task',{},task),error=>{
    assert.equal(error.requestId,'original-paid-task');assert.equal(error.code,'invalid_aspect_ratio')
    assert.match(error.message,/仅支持 16:9、9:16、1:1/);assert.ok(error.detail.includes(reason))
    return true
  })
  const historical=new api.GenerationRequestError('api','HFSY 视频生成失败',reason,{requestId:'original-paid-task'})
  assert.match(api.normalizeGenerationError(historical).message,/仅支持 16:9、9:16、1:1/)
  assert.equal(requests,0)
  assert.equal(api.aspectRatioErrorSummary('vendor rejected material'),undefined)
})

test('HFSY official image hosting sends raw base64 and parses its nested receipt', async (t) => {
  mockImageFileReader(t)
  const bytes = Buffer.from('89504e470d0a1a0a', 'hex')
  const uploads = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    uploads.push(String(url))
    assert.equal(String(url), 'https://www.hfsyapi.cn/v1/files/image-upload')
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer upload-key')
    assert.equal(new Headers(init.headers).get('Content-Type'), 'application/json')
    assert.equal(init.redirect, 'error')
    assert.deepEqual(JSON.parse(init.body), { base64: bytes.toString('base64'), mime_type: 'image/png', filename: 'test.png' })
    return Response.json({ success: true, message: '', data: { url: 'https://cdn.example.test/img-123.png', name: 'test.png', filename: 'img-123.png', size: bytes.length } })
  })
  assert.deepEqual(await api.uploadHfsyImage({ baseUrl: 'https://apigo.hfsyapi.cn/v1', apiKey: ' upload-key ' }, new File([bytes], 'test.png')), {
    url: 'https://cdn.example.test/img-123.png', name: 'test.png', filename: 'img-123.png', size: bytes.length,
  })
  assert.equal(uploads.length, 1)
})

test('HFSY official uploads use the same browser relay and desktop upstream path', async (t) => {
  mockImageFileReader(t)
  browserGlobal(t, 'window', { location: { href: 'http://localhost/' } })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), '/hfsy/v1/files/image-upload')
    assert.equal(new Headers(init.headers).get('x-disylab-hfsy-base'), 'https://www.hfsyapi.cn/v1')
    const native = resolveDesktopProviderRequest(String(url), init)
    assert.equal(native.url.href, 'https://www.hfsyapi.cn/v1/files/image-upload')
    assert.equal(new Headers(native.init.headers).get('authorization'), 'Bearer mock')
    assert.equal(new Headers(native.init.headers).has('x-disylab-hfsy-base'), false)
    return Response.json({ success: true, data: { url: 'https://cdn.example.test/image.png' } })
  })
  const blob = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' })
  assert.equal(await api.publishHfsyReferenceImage({ baseUrl: 'https://api.hfsyapi.cn/v1', apiKey: 'mock' }, blob), 'https://cdn.example.test/image.png')
})

test('HFSY hosting preserves signed URL expiry and rejects an already expired upload receipt', async (t) => {
  mockImageFileReader(t)
  const image=new Blob([Buffer.from('89504e470d0a1a0a','hex')],{type:'image/png'})
  const expiry=Math.floor(Date.now()/1000)+3600
  let responseExpiry=expiry
  t.mock.method(globalThis,'fetch',async()=>Response.json({success:true,data:{url:`https://cdn.example.test/image.png?Expires=${responseExpiry}`}}))
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock'}
  assert.equal((await api.uploadHfsyImage(settings,image)).expiresAt,new Date(expiry*1000).toISOString())
  responseExpiry=1
  await assert.rejects(api.uploadHfsyImage(settings,image),{detail:/已过期/})
})

test('video references republish signed official image URLs without altering their signatures', async (t) => {
  mockImageFileReader(t)
  const image = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'mock' }
  const signed = `https://s2-disy.oss-us-west-1.aliyuncs.com/image.png?Expires=${Math.floor(Date.now()/1000)+3600}&OSSAccessKeyId=mock&Signature=a%2Bb%3D`
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(String(url))
    if (String(url).endsWith('/files/image-upload')) return Response.json({ success: true, data: { url: signed } })
    assert.equal(init.body.type, 'image/png')
    assert.deepEqual(Buffer.from(await init.body.arrayBuffer()), Buffer.from(await image.arrayBuffer()))
    return Response.json({ url: `${url}?id=mock-published` }, { status: 201 })
  })
  assert.match(await api.publishHfsyReferenceImage(settings, image), /reference-assets\?id=mock-published$/)
  assert.equal(calls.length, 2)
  assert.equal(await api.publishHfsyReferenceImage(settings, image, undefined, 'image'), signed)
  assert.equal(calls.length, 3)
})

test('HFSY video references reuse live generated previews without downloading or uploading them again', async t => {
  browserGlobal(t,'window',{location:{href:'http://localhost/'}})
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('must not reupload a hosted preview')})
  const host='38c0cdaab27ccdf82263188fbcf94809.r2.cloudflarestorage.com'
  const now=Date.UTC(2026,11,9,7),source=`https://${host}/video/video-materials/original-preview.png?X-Amz-Date=20261209T060000Z&X-Amz-Expires=86400&X-Amz-Signature=keep%2Bthis%3D`
  t.mock.method(Date,'now',()=>now)
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-key'}
  assert.equal(await api.publishHfsyReferenceImage(settings,source),source)
  assert.equal(await api.publishHfsyReferenceImage(settings,`/apiyi/media?url=${encodeURIComponent(source)}`),source)
  assert.equal(calls,0)
  assert.equal(api.reusableHfsyReferenceImageUrl(source,now+24*60*60_000),undefined)
  assert.equal(api.reusableHfsyReferenceImageUrl(source.replace('86400','3700'),now),undefined)
  assert.equal(api.reusableHfsyReferenceImageUrl(source.replace(host,`${host}.attacker.test`),now),undefined)
  assert.equal(api.reusableHfsyReferenceImageUrl('https://other.example/preview.png'),undefined)
  const controller=new AbortController();controller.abort()
  await assert.rejects(api.publishHfsyReferenceImage(settings,source,controller.signal),{name:'AbortError'})
})

test('video references keep live R2 official receipts instead of sending the bytes to temporary hosting', async t => {
  mockImageFileReader(t)
  const now=Date.UTC(2026,11,9,7)
  t.mock.method(Date,'now',()=>now)
  const source='https://38c0cdaab27ccdf82263188fbcf94809.r2.cloudflarestorage.com/preview.png?X-Amz-Date=20261209T060000Z&X-Amz-Expires=86400&X-Amz-Signature=original'
  let calls=0
  t.mock.method(globalThis,'fetch',async url=>{
    calls++;assert.equal(String(url),'https://www.hfsyapi.cn/v1/files/image-upload')
    return Response.json({success:true,data:{url:source}})
  })
  const image=new Blob([Buffer.from('89504e470d0a1a0a','hex')],{type:'image/png'})
  assert.equal(await api.publishHfsyReferenceImage({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-key'},image),source)
  assert.equal(calls,1)
})

test('invalid reference URLs preserve the failed task ID and never resubmit generation', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('must not retry') })
  await assert.rejects(api.resumeHfsyVideoTask({ baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'mock', model: 'wan-3.0-480' }, 'failed-url', {}, { data: { status: 'failed', fail_reason: 'Invalid URL' } }), error => {
    assert.equal(error.requestId, 'failed-url')
    assert.match(error.message, /无法读取参考素材链接/)
    assert.match(error.detail, /不会自动重试/)
    return true
  })
  assert.equal(calls, 0)
})

test('HFSY Nano Banana 3 variants use verified native pixel tables including 8K', async t => {
 const bodies=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{assert.match(String(url),/\/image\/create$/);bodies.push(JSON.parse(init.body));return Response.json({status:'completed',images:[{url:'https://file.hfsyapi.cn/nano.png'}]})})
 for(const [model,resolution,size] of [['nano-banana-3','4K','3840x2160'],['nano-banana-3-8k','8K','7680x4320']]) {
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model}
  assert.equal(api.getHfsyImageCapabilities(settings.baseUrl,model).images,14)
  await api.generateRemoteImages(settings,{prompt:'巴士',count:1,aspectRatio:'16:9',resolution,referenceImages:['https://cdn.example.test/reference.png']})
  assert.equal(bodies.at(-1).size,size);assert.deepEqual(bodies.at(-1).reference_images,['https://cdn.example.test/reference.png'])
 }
 assert.equal(api.getHfsyImageCapabilities('https://www.hfsyapi.cn/v1','nano-banana-3').resolutions.includes('8K'),false)
})

test('local reference images use the same-origin bridge after official signed hosting', async t => {
 mockImageFileReader(t)
 browserGlobal(t,'window',{location:{href:'http://localhost/'},setTimeout,clearTimeout})
 const calls=[],image=new Blob([Buffer.from('89504e470d0a1a0a','hex')],{type:'image/png'})
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  calls.push(String(url))
  if(String(url).endsWith('/files/image-upload'))return Response.json({success:true,data:{url:`https://official.oss.aliyuncs.com/ref.png?Expires=${Math.floor(Date.now()/1000)+3600}&Signature=keep`}})
  assert.equal(String(url),'/hfsy-reference-relay')
  assert.deepEqual(Buffer.from(await init.body.arrayBuffer()),Buffer.from(await image.arrayBuffer()))
  return Response.json({url:'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets?id=stored'},{status:201})
 })
 const url=await api.publishHfsyReferenceImage({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-only'},image)
 assert.equal(url.endsWith('?id=stored'),true)
 assert.deepEqual(calls,['/hfsy/v1/files/image-upload','/hfsy-reference-relay'])
 assert.equal(resolveDesktopProviderRequest('/hfsy-reference-relay',{method:'POST'}).url.href,'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets')
})

test('HFSY refuses failed, malformed and nonpublic upload receipts without retrying elsewhere', async (t) => {
  mockImageFileReader(t)
  let calls = 0, nextResponse
  t.mock.method(globalThis, 'fetch', async () => { calls++; return nextResponse() })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'private-key' }
  const image = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' })
  for (const receipt of [
    { success: false, message: 'private-key denied' },
    { success: true, data: { url: 'https://127.0.0.1/private.png' } },
    { success: true, data: { url: 'http://cdn.example.test/insecure.png' } },
    { success: true, data: {} },
  ]) {
    nextResponse = () => Response.json(receipt)
    await assert.rejects(api.uploadHfsyImage(settings, image), error => error.message === 'HFSY 图床上传失败' && !error.detail.includes(settings.apiKey))
  }
  nextResponse = () => new Response('not JSON', { status: 502 })
  await assert.rejects(api.uploadHfsyImage(settings, image), /上传失败/)
  assert.equal(calls, 5)
  const controller = new AbortController(); controller.abort()
  await assert.rejects(api.uploadHfsyImage(settings, image, controller.signal), { name: 'AbortError' })
  await assert.rejects(api.uploadHfsyImage({ baseUrl: 'https://api.openai.com/v1', apiKey: 'other-vendor-key' }, image), /上传失败/)
  await assert.rejects(api.uploadHfsyImage(settings, { size: 21 * 1024 ** 2 }), /上传失败/)
  assert.equal(calls, 5)
})

test('HFSY image hosting prefers official, then uses the temporary service only on failure', async t => {
  mockImageFileReader(t)
  const image = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test-key' }
  const events = [], officialUrl = 'https://cdn.example.test/official.png'
  const backupUrl = 'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets?id=test'
  let failOfficial = false
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    events.push(String(url))
    if (String(url).endsWith('/files/image-upload')) return failOfficial ? Response.json({ success: false, message: 'unavailable' }, { status: 503 }) : Response.json({ success: true, data: { url: officialUrl } })
    assert.equal(String(url), 'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets')
    assert.equal(new Headers(init.headers).get('Content-Type'), 'image/png')
    assert.deepEqual(Buffer.from(await init.body.arrayBuffer()), Buffer.from(await image.arrayBuffer()))
    return Response.json({ url: backupUrl }, { status: 201 })
  })
  const first = await api.uploadHfsyImageWithFallback(settings, image)
  assert.equal(first.url, officialUrl); assert.equal(first.hosting, 'official'); assert.equal(events.length, 1)
  failOfficial = true
  const second = await api.uploadHfsyImageWithFallback(settings, image, undefined, 'ref.png', () => events.push('fallback'))
  assert.equal(second.url, backupUrl); assert.equal(second.hosting, 'temporary')
  assert.ok(Date.parse(second.expiresAt) > Date.now() + 3 * 60 * 60 * 1000)
  assert.deepEqual(events.slice(1), ['https://www.hfsyapi.cn/v1/files/image-upload', 'fallback', 'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets'])
})

test('HFSY image hosting does not use backup for cancellation, invalid local files or rejected credentials', async t => {
  mockImageFileReader(t)
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test-key' }
  const image = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' })
  const requests = [], controller = new AbortController()
  let rejectCredentials = true
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(String(url))
    if (rejectCredentials) return Response.json({ message: 'invalid key' }, { status: 401 })
    controller.abort(); throw controller.signal.reason
  })
  await assert.rejects(api.uploadHfsyImageWithFallback(settings, image), error => error.status === 401)
  rejectCredentials = false
  await assert.rejects(api.uploadHfsyImageWithFallback(settings, image, controller.signal), { name: 'AbortError' })
  await assert.rejects(api.uploadHfsyImageWithFallback(settings, { size: 0 }), /上传失败/)
  assert.deepEqual(requests, ['https://www.hfsyapi.cn/v1/files/image-upload', 'https://www.hfsyapi.cn/v1/files/image-upload'])
})

test('official image ratio catalogs retain portrait and landscape ultrawide choices',()=>{
  for(const [baseUrl,model] of [['https://ark.cn-beijing.volces.com/api/v3','doubao-seedream-5-5-261028'],['https://www.hfsyapi.cn/v1','seedream-5.5']]){
    const caps=api.getImageModelCapabilities(baseUrl,model)
    for(const ratio of ['21:9','9:21','3:4']){
      assert.ok(caps.ratios.includes(ratio),`${model}: ${ratio}`)
      assert.equal(api.resolveImageModelOptions(baseUrl,model,{aspectRatio:ratio,resolution:'2K'}).aspectRatio,ratio)
    }
  }
  const flash=api.getImageModelCapabilities('https://generativelanguage.googleapis.com/v1beta/openai','gemini-3.1-flash-image')
  for(const ratio of ['1:4','4:1','1:8','8:1'])assert.ok(flash.ratios.includes(ratio))
  assert.ok(!api.getImageModelCapabilities('https://generativelanguage.googleapis.com/v1beta/openai','gemini-3-pro-image').ratios.includes('1:8'))
})

test('official GPT formats reach JSON and multipart requests without flattening GIF bytes',async t=>{
  const previousWindow=globalThis.window
  globalThis.window={setTimeout,clearTimeout}
  t.after(()=>{if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow})
  const requests=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if (!init?.body) return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5v8AAAAASUVORK5CYII=','base64'),{headers:{'Content-Type':'image/png'}})
    requests.push(init.body instanceof FormData?Object.fromEntries(init.body):JSON.parse(init.body))
    return Response.json({data:[{b64_json:'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'}]})
  })
  const settings={baseUrl:'https://api.openai.com/v1',apiKey:'test',model:'gpt-image-2.6-flare'}
  assert.ok(api.getImageModelCapabilities(settings.baseUrl,settings.model).outputs.includes('gif'))
  assert.ok(api.getImageModelCapabilities(settings.baseUrl,'gpt-image-2').outputs.includes('transparent-png'))
  assert.ok(!api.getImageModelCapabilities(settings.baseUrl,'gpt-image-2.5-flare').outputs.includes('gif'))
  const gif=await api.generateRemoteImages(settings,{prompt:'loop',count:1,aspectRatio:'1:1',resolution:'1K',output:'gif'})
  assert.match(gif[0].url,/^data:image\/gif;base64,/)
  await api.generateRemoteImages(settings,{prompt:'icon',count:1,aspectRatio:'1:1',resolution:'1K',output:'transparent-png'})
  await api.generateRemoteImages(settings,{prompt:'edit',count:1,aspectRatio:'1:1',output:'transparent-png',referenceImages:['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB']}).catch(error=>assert.fail(error.detail))
  assert.equal(requests[0].output_format,'gif')
  for(const body of requests.slice(1)){assert.equal(body.background,'transparent');assert.equal(body.output_format,'png')}
})

test('Seedream RGBA constraints are checked before billing and 5.5 receives native background fields',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{requests.push(JSON.parse(init.body));return Response.json({data:[{url:'https://example.test/transparent.png'}]})})
  const base={baseUrl:'https://ark.cn-beijing.volces.com/api/v3',apiKey:'test'}
  const options={prompt:'transparent icon',count:1,aspectRatio:'9:21',resolution:'2K',output:'transparent-png'}
  await assert.rejects(api.generateRemoteImages({...base,model:'doubao-seedream-5-0-pro-260628'},options),/透明背景需要/)
  assert.equal(requests.length,0)
  await api.generateRemoteImages({...base,model:'doubao-seedream-5-5-261028'},options)
  assert.equal(requests[0].background,'transparent');assert.equal(requests[0].output_format,'png')
  const [w,h]=requests[0].size.split('x').map(Number);assert.ok(Math.abs(w/h-9/21)<.01)
})

test('removed model families cannot issue text, image or video generation requests',async t=>{
  let requests=0
  t.mock.method(globalThis,'fetch',async()=>{requests++;throw Error('must not submit')})
  const base={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'fake'}
  await assert.rejects(api.generateRemoteVideo({...base,model:'muse_video'},{prompt:'test',seconds:5,size:'16:9'}),/此模型已移除/)
  await assert.rejects(api.generateRemoteImages({...base,model:'MUSE-image'},{prompt:'test',count:1}),/此模型已移除/)
  await assert.rejects(api.generateRemoteText({...base,model:'muse-spark'},'test'),/此模型已移除/)
  const removed={baseUrl:'https://api.meta.ai/v1',apiKey:'fake',model:'legacy-alias'}
  await assert.rejects(api.fetchRemoteModels(removed),/此厂商已移除/)
  await assert.rejects(api.validateApiCredentials(removed),/此厂商已移除/)
  await assert.rejects(api.generateRemoteText(removed,'test'),/此厂商已移除/)
  assert.equal(requests,0)
})

test('refreshing authenticated HFSY models removes retired families from both account and marketplace catalogs',async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    if(String(url).includes('/api/pricing')) return Response.json({success:true,data:['muse-video','wan-3.0-720','Doubao-Seedance-2.0'].map(model_name=>({model_name,tags:['视频'],enable_groups:['default'],supported_endpoint_types:['video'],quota_type:1,model_price:0.3,price_per_second_display:true}))})
    return Response.json({data:[{id:'muse-video'},{id:'MUSE_image'},{id:'alias',name:'Muse Spark'},{id:'wan-3.0-720'},{id:'Doubao-Seedance-2.0'}]})
  })
  const models=await api.fetchRemoteModels({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'fake'})
  assert.deepEqual(models.map(x=>x.id),['wan-3.0-720'])
  assert.ok(models.every(x=>x.capability==='video'))
})

test('HFSY prefers the requested www price page over stale secondary and account-only listings',async t=>{
 const seen=[]
 const row=(model_name,tags)=>({model_name,tags,enable_groups:['default'],supported_endpoint_types:['openai'],quota_type:1,model_price:0.3,price_per_second_display:true})
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  seen.push(String(url))
  if(String(url).includes('/api/pricing')){
   assert.equal(new Headers(init.headers).has('Authorization'),false)
   return Response.json({success:true,data:String(url).includes('apigo.')?[row('seed-audio-1.5','音频'),row('retired-public-only','视频')]:[row('sd-2.5-1080-nv',undefined)]})
  }
  return Response.json({data:[{id:'sd-2.5-1080-nv'},{id:'seed-audio-1.5'},{id:'gpt-image-2'}]})
 })
 const models=await api.fetchRemoteModels({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'account-key'})
 assert.equal(models.length,1)
 assert.equal(models.some(m=>m.id==='seed-audio-1.5'),false)
 assert.equal(models.find(m=>m.id==='sd-2.5-1080-nv').capability,'video')
 assert.ok(!models.some(m=>m.id==='gpt-image-2'))
 assert.ok(!models.some(m=>m.id==='retired-public-only'))
 assert.ok(seen.includes('https://www.hfsyapi.cn/api/pricing'))
 assert.ok(seen.includes('https://apigo.hfsyapi.cn/api/pricing'))
})

test('video workflows expose editing only on verified connections across Seedance, WAN and native Grok families',async()=>{
  const composer=await import(asModule(await compile('./agentComposer.ts')))
  const families=[
    ['https://www.hfsyapi.cn/v1','Doubao-Seedance-2.0',false,true],
    ['https://api.hfsyapi.cn/v1','Doubao-Seedance-2.0-fast',false,true],
    ['https://www.hfsyapi.cn/v1','Doubao-Seedance-2.5',false,true],
    ['https://www.hfsyapi.cn/v1','sd-2-fast-480',false,true],
    ['https://www.hfsyapi.cn/v1','sd-2.5-720',true,true],
    ['https://ark.cn-beijing.volces.com/api/v3','doubao-seedance-2-0-260128',false,true],
    ['https://ark.cn-beijing.volces.com/api/v3','doubao-seedance-2-5-260628',false,true],
    ['https://www.hfsyapi.cn/v1','wan-3.0-720',false,true],
    ['https://api.x.ai/v1','grok-imagine-video',true,false],
    ['https://api.x.ai/v1','grok-imagine-video-1.5',false,true],
    ['https://api.apimart.ai/v1','seedance-2.5',false,true],
    ['https://api.minimaxi.com/v1','MiniMax-H3',false,true],
    ['https://jimeng.jianying.com/cli','seedance2.0fast',false,false],
  ]
  for(const [base,model,canEdit,frames] of families){
    const editing=api.videoEditingCapabilities(base,model),rules=api.videoReferenceRules(base,model)
    const options={ratios:[],resolutions:[],editing,modes:composer.videoGenerationModes(rules,true,editing)}
    assert.equal(editing.supported,canEdit,`${base} ${model}`)
    assert.equal(options.modes.some(x=>x.value==='frames'),frames,model)
    assert.equal(composer.composerVideoInputIssue({kind:'video',videoWorkflow:'edit'},options,0,1)===undefined,canEdit,model)
    assert.equal(composer.composerVideoInputIssue({kind:'video',videoWorkflow:'frames'},options,2,0)===undefined,frames,model)
  }
})

test('HFSY editing uses explicit mode and video_url, without submitting reference generation', async t => {
 const bodies=[],original='https://cdn.example.test/original.mp4?signature=original',helper='https://cdn.example.test/coat.png'
 t.mock.method(globalThis,'fetch',async(url,init={})=>{if(init.method==='POST'){bodies.push(JSON.parse(init.body));return Response.json({id:'edit-one',status:'completed',video_url:original,result_url:'https://cdn.example.test/edited.mp4'})}assert.ok(!String(url).includes('original.mp4'));return new Response('video',{headers:{'content-type':'video/mp4'}})})
 for(const model of ['sd-2.5-1080','sd-2.5-720','sd-2.5-flash-720-fixed']) {
  await api.generateRemoteVideo({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test',model},{prompt:'只把外套换成红色',mode:'video_edit',seconds:6,sourceSeconds:6,size:'16:9',referenceVideo:original,referenceImages:[helper]})
  const body=bodies.at(-1);assert.equal(body.mode,'edit');assert.equal(body.video_url,original);assert.deepEqual(body.images,[helper]);assert.equal('videos' in body,false)
 }
 await api.generateRemoteVideo({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test',model:'sd-2.5-720'},{prompt:'把原片所有巴士换为 @image1 的紫色巴士；@image2 为确认效果。',mode:'video_edit',seconds:7,sourceSeconds:6.687,size:'16:9',referenceVideo:original,referenceImages:[helper,'https://cdn.example.test/preview.png']})
 assert.equal(bodies.at(-1).duration,7)
 assert.ok(bodies.at(-1).prompt.startsWith('把原片所有巴士换为 @image1 的紫色巴士；@image2 为确认效果。'))
 assert.ok(!bodies.at(-1).prompt.includes('只作为本次修改的辅助参考'))
 assert.deepEqual(bodies.at(-1).images,[helper,'https://cdn.example.test/preview.png'])
 const before=bodies.length
 await assert.rejects(api.generateRemoteVideo({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test',model:'sd-2.5-1080'},{prompt:'换衣服',mode:'video_edit',seconds:10,sourceSeconds:6.687,size:'16:9',referenceVideo:original}),{detail:/时长与原视频一致/})
 assert.equal(bodies.length,before)
})

test('unsupported editing and invalid original clips are rejected before any provider request', async (t) => {
  let requests=0
  t.mock.method(globalThis,'fetch',async()=>{requests++;throw Error('must not call provider')})
  const source='https://cdn.example.test/original.mp4'
  const options={prompt:'只改衣服颜色',seconds:5,size:'16:9',mode:'video_edit'}
  for(const [settings,extra,reason] of [
    [{baseUrl:'https://unknown.example/v1',model:'wan-3.0-720'},{referenceVideos:[source]},/尚未接通视频编辑/],
    [{baseUrl:'https://api.apiyi.com/v1',model:'wan2.7-videoedit'},{referenceVideos:[source]},/尚未接通视频编辑/],
    [{baseUrl:'https://www.hfsyapi.cn/v1',model:'sd-2.5-720'},{},/只接受 1 段/],
    [{baseUrl:'https://www.hfsyapi.cn/v1',model:'sd-2.5-720'},{referenceVideos:[source,source+'2']},/只接受 1 段/],
    [{baseUrl:'https://www.hfsyapi.cn/v1',model:'sd-2.5-720'},{referenceVideos:[source],firstFrame:'https://cdn.example.test/first.png'},/不能同时指定首尾帧/],
    [{baseUrl:'https://api.x.ai/v1',model:'grok-imagine-video'},{referenceVideos:[source],referenceImages:['https://cdn.example.test/coat.png']},/最多接收 0 张/],
  ]) await assert.rejects(api.generateRemoteVideo({...settings,apiKey:'fake'}, {...options,...extra}),error=>reason.test(error.detail))
  assert.equal(requests,0)
})

test('explicit native Grok editing omits output parameters which the official API does not accept', async (t) => {
  const source='https://cdn.example.test/original.mp4'
  let posted
  t.mock.method(globalThis,'fetch',async(url,init={})=>{
    if(init.method==='POST') {
      assert.match(String(url),/videos\/edits$/)
      posted=JSON.parse(init.body)
      return Response.json({request_id:'edit-one'})
    }
    if(String(url).endsWith('/videos/edit-one')) return Response.json({status:'done',video:{url:'https://vidgen.x.ai/result.mp4'}})
    return new Response('edited bytes',{headers:{'content-type':'video/mp4'}})
  })
  browserGlobal(t,'window',{location:{href:'http://localhost/'},setTimeout:callback=>setTimeout(callback,0),clearTimeout})
  const result=await api.generateRemoteVideo({baseUrl:'https://api.x.ai/v1',model:'grok-imagine-video',apiKey:'fake'}, {prompt:'改成黏土风格',mode:'video_edit',seconds:30,size:'21:9',aspectRatio:'21:9',resolution:'1080p',referenceVideos:[source]})
  assert.deepEqual(Object.keys(posted).sort(),['model','prompt','video'])
  assert.deepEqual(posted.video,{url:source})
  assert.equal(await result.blob.text(),'edited bytes')
  assert.equal(api.videoEditingCapabilities('https://api.x.ai/v1','grok-imagine-video').inheritsSource,true)
  assert.equal(api.videoReferenceSettingsIssue('https://api.x.ai/v1','grok-imagine-video','video_edit',30,1,'1080p'),undefined)
})

test('recovery exposes progress and fresh task URLs without ever creating a generation', async (t) => {
  const events=[]
  const source='https://v11-octo-download.jianying.com/video/result.mp4?download=true'
  t.mock.method(globalThis,'fetch',async(url,init={})=>{
    assert.notEqual(init.method,'POST')
    if(String(url).includes('/video/query?')) return Response.json({success:true,data:{status:'completed',video_url:source}})
    assert.equal(String(url),source)
    events.push('download')
    return new Response('complete recovered video',{headers:{'content-type':'video/mp4'}})
  })
  const result=await api.readRecoverableVideo({taskId:'original-paid-task',settings:{baseUrl:'https://api.hfsyapi.cn/v1',apiKey:'test-key',model:'sd-2-fast-480'},onProgress:(_,status)=>events.push(status),onResultUrl:(url,id)=>events.push([url,id])})
  assert.equal(await result.blob.text(),'complete recovered video')
  assert.ok(events.findIndex(value=>Array.isArray(value)&&value[0]===source)<events.indexOf('download'))
  assert.ok(events.includes('downloading'));assert.ok(events.includes('completed'))
})

test('failed video downloads preserve HTTP status and server diagnostics for the user', async (t) => {
  browserGlobal(t,'window',{location:{href:'http://localhost/'},setTimeout:callback=>setTimeout(callback,0),clearTimeout})
  t.mock.method(globalThis,'fetch',async()=>new Response('media host not allowed',{status:403}))
  const source='https://v11-octo-download.jianying.com/video/result.mp4?signature=private'
  await assert.rejects(api.downloadGeneratedVideoBlob(source),error=>{
    assert.match(error.detail,/HTTP 403/)
    assert.match(error.detail,/media host not allowed/)
    assert.doesNotMatch(error.detail,/没有使用这个模型的权限/)
    assert.match(error.detail,/下载转发/)
    assert.equal(error.detail.includes('signature=private'),false)
    assert.deepEqual(error.resultUrls,[source])
    return true
  })
})

test('HFSY fast-720 recovery queries an existing task and downloads its nested result without a POST', async (t) => {
  const source = 'https://8899c23401e9d8eb6bf66cf5e6a08877.r2.cloudflarestorage.com/video/clean/mock.mp4?signature=mock'
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    requests.push({ url: String(url), method: init.method ?? 'GET', auth: new Headers(init.headers).get('authorization') })
    if (String(url).includes('/video/query?')) return Response.json({ data: [{ status: 'SUCCESS', result: { result_url: source } }] })
    return new Response('mock-video', { headers: { 'Content-Type': 'video/mp4' } })
  })
  const progress = []
  const result = await api.resumeHfsyVideoTask({ baseUrl: 'https://api.hfsyapi.cn/v1', apiKey: 'fake', model: 'sd-2-fast-720' }, 'task-fast-720', {
    onProgress: (percent, status) => progress.push([percent, status]),
  })
  assert.equal(result.sourceUrl, source)
  assert.deepEqual(requests, [
    { url: 'https://api.hfsyapi.cn/v1/video/query?id=task-fast-720', method: 'GET', auth: 'Bearer fake' },
    { url: source, method: 'GET', auth: null },
  ])
  assert.deepEqual(progress.slice(-2), [[100, 'downloading'], [100, 'completed']])
})

test('desktop translates browser relay paths without depending on the dev server', () => {
  const cases = [
    ['/hfsy/v1/image/query/task_1', { 'x-disylab-hfsy-base': 'https://api.hfsyapi.cn/v1' }, 'https://api.hfsyapi.cn/v1/image/query/task_1'],
    ['/hfsy/__root__/api/pricing', { 'x-disylab-hfsy-base': 'https://www.hfsyapi.cn/v1' }, 'https://www.hfsyapi.cn/api/pricing'],
    ['/apiyi/seedance/v1/contents/generations/tasks', { 'x-disylab-apiyi-origin': 'https://vip.apiyi.com' }, 'https://vip.apiyi.com/v1/contents/generations/tasks'],
    ['/visionary/tasks/job_1', {}, 'https://api.visionary.beer/v1/tasks/job_1'],
  ]
  for (const [path, headers, target] of cases) {
    const request = resolveDesktopProviderRequest(path, { headers: { ...headers, Authorization: 'Bearer test' } })
    assert.equal(request.url.href, target)
    assert.deepEqual([...request.init.headers.keys()].filter((name) => name.startsWith('x-disylab-')), [])
    assert.equal(request.init.headers.get('authorization'), 'Bearer test')
  }
  assert.equal(resolveDesktopProviderRequest('/prompt-library/catalog.json'), undefined)
  assert.equal(resolveDesktopProviderRequest('data:image/png;base64,AA=='), undefined)
  assert.equal(resolveDesktopProviderRequest('http://tauri.localhost/apiyi/media?url=https%3A%2F%2Ffile.hfsyapi.cn%2Fimage.png', undefined, 'http://tauri.localhost').url.href, 'https://file.hfsyapi.cn/image.png')
  assert.throws(() => resolveDesktopProviderRequest('/hfsy/v1/models', { headers: { 'x-disylab-hfsy-base': 'https://example.test/v1' } }))
})

test('desktop media keeps HFSY authorization scoped to its known CDN hosts', () => {
  const headers = { 'x-disylab-media-authorization': 'Bearer test' }
  const trusted = resolveDesktopProviderRequest('/apiyi/media?url=https%3A%2F%2Fwww.qixinai.net%2Ffile.mp4', { headers })
  assert.equal(trusted.init.headers.get('authorization'), 'Bearer test')
  assert.equal(trusted.init.headers.get('referer'), 'https://www.hfsyapi.cn/')
  assert.equal(trusted.init.maxRedirections, 0)
  const unknown = resolveDesktopProviderRequest('/apiyi/media?url=https%3A%2F%2Fexample.test%2Ffile.mp4', { headers })
  assert.equal(unknown.init.headers.get('authorization'), null)
  assert.equal(unknown.init.headers.get('x-disylab-media-authorization'), null)
  const jimeng = resolveDesktopProviderRequest('/apiyi/media?url=' + encodeURIComponent('https://v3-dreamnia.jimeng.com/video.mp4'), { headers: { ...headers, Authorization: 'Bearer private', Cookie: 'private=test' } })
  assert.equal(jimeng.init.headers.get('referer'), 'https://jimeng.jianying.com/')
  assert.equal(jimeng.init.headers.get('origin'), 'https://jimeng.jianying.com')
  for (const name of ['authorization', 'cookie', 'x-disylab-media-authorization']) assert.equal(jimeng.init.headers.get(name), null)
})

test('prompt output detection separates requested formats from reference and negated formats', () => {
  const examples = [
    ['一只猫点头，做成 GIF 动图', 'gif'],
    ['制作循环动图', 'gif'],
    ['生成 ＳＶＧ 标志', 'svg'],
    ['背景设置为透明，保存为 PNG', 'transparent-png'],
    ['生成透明的 PNG 图标', 'transparent-png'],
    ['Make an icon with a transparent background', 'transparent-png'],
    ['做个无背景 SVG', 'svg'],
    ['参考 SVG，做成 GIF', 'gif'],
    ['参照这个 GIF 做一个 SVG 标志', 'svg'],
    ['Use the reference image and make a transparent PNG', 'transparent-png'],
    ['把 GIF 转成透明底 PNG', 'transparent-png'],
    ['不用 GIF 或 SVG，输出 PNG', 'png'],
    ['不要输出 GIF', undefined],
    ['Do not export SVG', undefined],
    ['Output a PNG, not an animated GIF', 'png'],
    ['参考上传的 GIF，画一张海报', undefined],
    ['用 GIF 字样做一张海报', undefined],
    ['https://example.test/logo.svg 画一个城市剪影', undefined],
    ['@[node:reference.gif] 输出一张静态图', undefined],
    ['生成一张普通照片', undefined],
  ]
  for (const [prompt, expected] of examples) assert.equal(inferImageOutput(prompt), expected, prompt)
})

test('format detection allows documented model support and blocks unsupported special requests', () => {
  const base = 'https://grsaiapi.com/v1'
  const flare = api.getGrsaiImageCapabilities(base, 'gpt-image-2.6-flare').outputs
  const legacy = api.getGrsaiImageCapabilities(base, 'gpt-image-2.5').outputs
  assert.equal(imageOutputIntent('请输出 GIF', flare).output, 'gif')
  assert.equal(imageOutputIntent('背景透明', flare).output, 'transparent-png')
  assert.equal(imageOutputIntent('请输出 GIF', legacy).blocked, true)
  assert.equal(imageOutputIntent('请输出 SVG', flare).blocked, true)
  assert.match(imageOutputIntent('生成动图').message, /尚未确认支持 GIF/)
  assert.equal(imageOutputIntent('输出 PNG').blocked, false)
})

test('unknown model IDs stay unclassified instead of being silently treated as text', () => {
  assert.equal(api.inferModelCapability('vendor-next-gen-2026'), 'unknown')
  assert.equal(api.isModelAutoEnabled({ id: 'vendor-next-gen-2026', name: 'Next Gen', capability: 'unknown' }), false)
  assert.equal(api.inferModelCapability('gpt-image-2'), 'image')
  assert.equal(api.inferModelCapability('wan2.7-t2v'), 'video')
  assert.equal(api.inferModelCapability('gemini-2.5-flash'), 'text')
  assert.equal(api.inferModelCapability('gpt-5.4'), 'text')
  assert.equal(api.inferModelCapability('nano-banana-pro'), 'image')
})

test('GPT Image 2 preserves exact portrait ratios while legacy image models retain compatible buckets', () => {
  assert.equal(api.resolveImageRequestSize('gpt-image-2', '9:16', '1K'), '1024x1824')
  assert.equal(api.resolveImageRequestSize('gpt-image-2-2026-04-21', '16:9', '2K'), '2560x1440')
  assert.equal(api.resolveImageRequestSize('gpt-image-2', '3:1', '4K'), '3840x1280')
  assert.equal(api.resolveImageRequestSize('gpt-image-1.5', '9:16', '1K'), '1024x1536')
})

test('HFSY balance stays unavailable on the public website without sending account requests', async t => {
  let requests=0
  t.mock.method(globalThis,'fetch',async()=>{requests++;return Response.json({})})
  await assert.rejects(()=>api.fetchProviderCredits({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-only-key'}),/仅在私人桌面版/)
  assert.equal(requests,0)
})

function browserGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name])
}

test('GRS GPT Image uses documented format, quality and resolution fields', async (t) => {
  const bodies = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    bodies.push({ url: String(url), body: init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(init.body) })
    return Response.json({ id: 'image-1', status: 'succeeded', results: [{ url: 'https://file1.aitohumanize.com/file/result.gif' }] })
  })
  const settings = { baseUrl: 'https://grsai.dakka.com.cn/v1', apiKey: 'test' }
  const options = { prompt: 'animate', count: 1, aspectRatio: '9:16', resolution: '2K', detail: 'high' }
  await api.generateRemoteImages({ ...settings, model: 'gpt-image-2.6-sunburst' }, { ...options, output: 'gif' })
  await api.generateRemoteImages({ ...settings, model: 'gpt-image-2.6' }, { ...options, output: 'svg' })
  await api.generateRemoteImages({ ...settings, model: 'gpt-image-2.5-sunburst' }, { ...options, detail: 'xhigh', output: 'transparent-png' })
  await api.generateRemoteImages({ ...settings, model: 'nano-banana-2.1' }, { ...options, aspectRatio: '1:4' })
  await api.generateRemoteImages({ ...settings, baseUrl: settings.baseUrl + '/images/generations', model: 'gpt-image-2.6-flare' }, { ...options, output: 'gif' })
  await api.generateRemoteImages({ ...settings, baseUrl: settings.baseUrl + '/images/edits', model: 'gpt-image-2.6' }, { ...options, output: 'gif', referenceImages: ['https://example.test/source.png'] })
  await assert.rejects(() => api.generateRemoteImages({ ...settings, model: 'gpt-image-2.5' }, { ...options, output: 'gif' }), /不支持此输出格式/)
  assert.equal(bodies.length, 6)
  assert.deepEqual(bodies[0], { url: `${settings.baseUrl}/api/generate`, body: { model: 'gpt-image-2.6-sunburst', prompt: 'animate', images: [], aspectRatio: '1152x2048', replyType: 'async', quality: 'high', outputFormat: 'gif' } })
  assert.deepEqual([bodies[1].body.aspectRatio, bodies[1].body.quality, bodies[1].body.outputFormat], ['9:16', 'auto', 'svg'])
  assert.deepEqual([bodies[2].body.quality, bodies[2].body.background, bodies[2].body.outputFormat], ['xhigh', 'transparent', 'png'])
  assert.deepEqual([bodies[3].body.aspectRatio, bodies[3].body.imageSize, bodies[3].body.outputFormat], ['1:4', '2K', undefined])
  assert.equal(bodies[4].url, `${settings.baseUrl}/images/generations`)
  assert.equal(bodies[4].body.output_format, 'gif')
  assert.equal(bodies[5].url, `${settings.baseUrl}/images/edits`)
  assert.deepEqual([bodies[5].body.image, bodies[5].body.output_format], ['https://example.test/source.png', 'gif'])
})

test('GRS images report numeric progress and keep status-only polls distinct', async (t) => {
  browserGlobal(t, 'window', { setTimeout(callback) { callback(); return 1 }, clearTimeout() {} })
  const payloads = [
    { data: { id: 'image-progress' } },
    { data: { status: 'queued', progress: 0 } },
    { status: 'success', data: { status: 'running', progress: 37 } },
    { data: { status: 'running', progress: -1 } },
    { data: { status: 'succeeded' } },
    { data: { status: 'succeeded', results: [{ url: 'https://example.test/output.gif' }] } },
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(payloads.shift()))
  const progress = []
  const images = await api.generateRemoteImages(
    { baseUrl: 'https://grsai.dakka.com.cn/v1', apiKey: 'test', model: 'gpt-image-2.6' },
    { prompt: 'animate', count: 1, output: 'gif', onProgress: (...event) => progress.push(event) },
  )
  assert.equal(images.length, 1)
  assert.deepEqual(progress, [
    [undefined, 'queued'],
    [0, 'queued'],
    [37, 'running'],
    [undefined, 'running'],
    [undefined, 'succeeded'],
  ])
})

test('GRS Wan and Agnes use the native frame route and retain task IDs across polling', async (t) => {
  browserGlobal(t, 'window', { setTimeout(callback) { callback(); return 1 }, clearTimeout() {} })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body && JSON.parse(init.body) })
    if (String(url).endsWith('/api/generate')) return Response.json({ id: 'video-job', status: 'queued' })
    if (String(url).endsWith('/api/result?id=video-job')) return Response.json({ id: 'video-job', status: 'succeeded', results: [{ url: 'https://file1.aitohumanize.com/file/movie.mp4' }] })
    return new Response(new Blob(['video'], { type: 'video/mp4' }))
  })
  const settings = { baseUrl: 'https://grsaiapi.com/v1', apiKey: 'test' }
  const options = { prompt: 'motion', size: '720x1280', aspectRatio: '9:16', seconds: 12, firstFrame: 'https://example.test/first.png', lastFrame: 'https://example.test/last.png' }
  let savedTask
  for (const model of ['agnes-video-2.5', 'wan-3.0']) {
    const result = await api.generateRemoteVideo({ ...settings, model }, { ...options, onTaskId: (id) => { savedTask = id } })
    assert.equal(savedTask, 'video-job')
    assert.equal(await result.blob.text(), 'video')
  }
  assert.equal(calls[0].url, `${settings.baseUrl}/api/generate`)
  assert.deepEqual(calls[0].body, { model: 'agnes-video-2.5', prompt: 'motion', aspectRatio: '9:16', resolution: '720p', duration: 12, replyType: 'async', firstFrame: options.firstFrame, lastFrame: options.lastFrame })
  assert.equal(calls[1].url, `${settings.baseUrl}/api/result?id=video-job`)
  assert.equal(calls[1].method, 'GET')
  assert.equal(calls[3].body.model, 'wan-3.0')
  await assert.rejects(() => api.generateRemoteVideo({ ...settings, model: 'minimax-h3' }, { ...options, lastFrame: undefined, resolution: '1080p' }), /参数不受支持/)
  assert.equal(calls.length, 6)
  await api.generateRemoteVideo({ ...settings, model: 'minimax-h3' }, { ...options, lastFrame: undefined, seconds: 10, resolution: '1080p' })
  assert.equal(calls[6].body.aspectRatio, 'portrait')
  assert.deepEqual(calls[6].body.images, [options.firstFrame])
})

test('GRS uses Gemini native JSON and SSE only when the connection selects v1beta', async (t) => {
  const urls = []
  const gemini = { candidates: [{ content: { parts: [{ thought: true, text: 'private' }, { text: 'visible' }] } }] }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    urls.push(String(url))
    if (String(url).includes(':streamGenerateContent')) return new Response(`data: ${JSON.stringify(gemini)}\n\n`, { headers: { 'content-type': 'text/event-stream' } })
    if (String(url).endsWith(':generateContent')) {
      assert.equal(JSON.parse(init.body).contents[0].parts[0].text, 'hello')
      return Response.json(gemini)
    }
    return Response.json({ choices: [{ message: { content: 'compatible' } }] })
  })
  const settings = { apiKey: 'test', model: 'gemini-3.8-flash' }
  assert.equal(await api.generateRemoteText({ ...settings, baseUrl: 'https://grsaiapi.com/v1' }, 'hello'), 'compatible')
  assert.equal(await api.generateRemoteText({ ...settings, baseUrl: 'https://grsaiapi.com/v1beta' }, 'hello'), 'visible')
  assert.equal(await api.generateRemoteText({ ...settings, baseUrl: 'https://grsaiapi.com/v1beta/models/example:streamGenerateContent' }, 'hello'), 'visible')
  assert.deepEqual(urls, ['https://grsaiapi.com/v1/chat/completions', 'https://grsaiapi.com/v1beta/models/gemini-3.8-flash:generateContent', 'https://grsaiapi.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse'])
})

test('HFSY hides account models that have no returned public price', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const headers = new Headers(init.headers)
    if (String(url).endsWith('/api/pricing')) {
      assert.equal(headers.get('authorization'), null)
      return Response.json({ success: true, data: [{ model_name: 'minimax-h3', tags: ['视频'], enable_groups: ['default'], supported_endpoint_types: ['openai'] }] })
    }
    assert.equal(String(url), 'https://www.hfsyapi.cn/v1/models')
    assert.equal(headers.get('authorization'), 'Bearer test')
    return Response.json({ data: [{ id: 'gpt-image-2.6-flare' }, { id: 'wan-3.0-720' }, { id: 'retired-unrecognized-id' }] })
  })
  const result = await api.fetchRemoteModels({ baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test' })
  assert.deepEqual(result, [])
})

test('HFSY uses backup pricing only on primary failure and never falls back to account-only models',async t=>{
 let failAll=false,malformedAccount=false
 t.mock.method(globalThis,'fetch',async url=>{
  if(String(url).endsWith('/models'))return Response.json(malformedAccount?{message:'invalid'}:{data:[{id:'seed-audio-1.5'},{id:'account-only'}]})
  if(failAll||String(url).includes('www.'))return new Response('unavailable',{status:503})
  return Response.json({success:true,data:[{model_name:'seed-audio-1.5',tags:'音频',enable_groups:['default'],supported_endpoint_types:['openai']}]})
 })
 const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock'}
 assert.deepEqual((await api.fetchRemoteModels(settings)).map(m=>m.id),['seed-audio-1.5'])
 failAll=true;await assert.rejects(api.fetchRemoteModels(settings),/价格目录暂时不可用/)
 failAll=false;malformedAccount=true;await assert.rejects(api.fetchRemoteModels(settings),/无效的账号模型目录/)
})

test('reviewed documented images survive regional omissions from the pricing page',async t=>{
 t.mock.method(globalThis,'fetch',async url=>String(url).endsWith('/models')
  ?Response.json({data:[{id:'gpt-image-2.6'},{id:'nano-banana-3'},{id:'kling-4.5-480'}]})
  :Response.json({success:true,data:['gpt-image-2.6','nano-banana-3','kling-4.5-480'].map(model_name=>({model_name,tags:/kling/.test(model_name)?'视频':'图片',enable_groups:['default'],supported_endpoint_types:['openai'],quota_type:1,model_price:.1}))}))
 assert.deepEqual((await api.fetchRemoteModels({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock'})).map(m=>m.id).sort(),['gpt-image-2.6','nano-banana-3','kling-4.5-480'].sort())
})

test('HFSY native images use documented pixel sizes, transparency and GET polling', async (t) => {
  browserGlobal(t, 'window', { setTimeout(callback) { callback(); return 1 }, clearTimeout() {} })
  const requests = []
  const url = 'https://file.hfsyapi.cn/2026/09/24/result.png'
  const payloads = [
    Response.json({ id: 'task_image', status: 'queued', images: [] }),
    new Response(null, { status: 504 }),
    Response.json({ data: { status: 'in_progress', progress: '42%', images: [{ url: 'https://file.hfsyapi.cn/preview.png' }] } }),
    Response.json({ id: 'task_image', status: 'completed', images: [{ url, revised_prompt: 'draw' }], error: null }),
  ]
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), method: init.method ?? 'GET', base: new Headers(init.headers).get('X-DisyLab-HFSY-Base'), body: init.body && JSON.parse(init.body) })
    return payloads.shift()
  })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1/image/create', apiKey: 'test', model: 'gpt-image-2.6-flare' }
  const options = { prompt: 'draw', count: 1, aspectRatio: '16:9', resolution: '4K', detail: 'high', referenceImages: ['https://cdn.example.test/ref.png'] }
  const progress = []
  const ids = []
  const images = await api.generateRemoteImages(settings, { ...options, output: 'transparent-png', onProgress: (...event) => progress.push(event), onTaskId: (id) => ids.push(id) })
  assert.deepEqual(requests[0], {
    url: '/hfsy/v1/image/create', method: 'POST', base: 'https://www.hfsyapi.cn/v1',
    body: { model: settings.model, prompt: 'draw', size: '3840x2160', reference_images: options.referenceImages, background: 'transparent' },
  })
  assert.deepEqual(requests.slice(1).map(({ url, method, base }) => [url, method, base]), [
    ['/hfsy/v1/image/query/task_image', 'GET', 'https://www.hfsyapi.cn/v1'],
    ['/hfsy/v1/image/query/task_image', 'GET', 'https://api.hfsyapi.cn/v1'],
    ['/hfsy/v1/image/query/task_image', 'GET', 'https://api.hfsyapi.cn/v1'],
  ])
  assert.deepEqual(ids, ['task_image'])
  assert.deepEqual(progress, [[undefined, 'queued'], [42, 'in_progress']])
  assert.deepEqual(images, [{ url: `/apiyi/media?url=${encodeURIComponent(url)}`, revisedPrompt: 'draw' }])
  assert.deepEqual(api.getImageModelCapabilities(settings.baseUrl, 'gpt-image-2.6').resolutions, ['1K'])
  assert.deepEqual(api.getImageModelCapabilities(settings.baseUrl, 'gpt-image-2.6-sunburst').outputs, ['png', 'transparent-png', 'gif'])
  await assert.rejects(() => api.generateRemoteImages(settings, { ...options, output: 'svg' }), /HFSY 图片参数/)
  await assert.rejects(() => api.generateRemoteImages({ ...settings, model: 'gpt-image-2.6' }, { ...options, referenceImages: Array(7).fill(options.referenceImages[0]) }), /HFSY 图片参数/)
  assert.equal(requests.length, 4)
})

test('HFSY GPT Image 2.6 sends GIF output on the native create route and preserves GIF results', async t => {
  const requests=[]
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    requests.push({url:String(url),body:init.body && JSON.parse(init.body)})
    return Response.json({status:'completed',images:[{url:'https://file.hfsyapi.cn/result.gif'}]})
  })
  for(const model of ['gpt-image-2.6','gpt-image-2.6-flare','gpt-image-2.6-sunburst']){
    const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test',model}
    assert.ok(api.getImageModelCapabilities(settings.baseUrl,model).outputs.includes('gif'))
    const results=await api.generateRemoteImages(settings,{prompt:'A looping animated cat',count:1,output:'gif',aspectRatio:'1:1',resolution:'1K'})
    assert.match(results[0].url,/result\.gif/)
    assert.equal(requests.at(-1).body.output_format,'gif')
    assert.match(requests.at(-1).url,/\/image\/create$/)
  }
  assert.ok(!api.getImageModelCapabilities('https://www.hfsyapi.cn/v1','gpt-image-2.5-flare').outputs.includes('gif'))
})

test('HFSY text uses chat completions, handles SSE chunks and reports error envelopes', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push([String(url), JSON.parse(init.body), new Headers(init.headers).get('authorization')])
    if (requests.length === 1) return Response.json({ choices: [{ message: { content: '普通回答' } }] })
    if (requests.length === 2) return new Response([
      'data: {"choices":[{"delta":{"role":"assistant"}}]}',
      'data: {"choices":[{"delta":{"content":"你好"}}]}',
      'data: {"choices":[{"delta":{"content":"世界"}}]}',
      'data: [DONE]',
    ].join('\r\n\r\n'), { headers: { 'content-type': 'text/plain' } })
    return Response.json({ success: false, message: '模型未授权' })
  })
  const settings = { baseUrl: 'https://www.hfsyapi.cn', model: 'gpt-5.5', apiKey: 'test' }
  assert.equal(await api.generateRemoteText(settings, '你好'), '普通回答')
  assert.equal(await api.generateRemoteText(settings, '你好', { stream: true }), '你好世界')
  await assert.rejects(() => api.generateRemoteText(settings, '你好'), (error) => error.category === 'api' && /模型未授权/.test(error.detail))
  assert.deepEqual(requests[0], ['https://www.hfsyapi.cn/v1/chat/completions', { model: 'gpt-5.5', messages: [{ role: 'user', content: '你好' }], stream: false }, 'Bearer test'])
  assert.equal(requests[1][1].stream, true)
})

test('HFSY routes MiniMax, Kling and native Seedance using their own fields', async (t) => {
  const bodies = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init?.method === 'POST') {
      bodies.push(JSON.parse(init.body))
      return Response.json({ data: { id: 'task_video', status: 'completed', result_url: 'https://file.hfsyapi.cn/video.mp4' } })
    }
    return new Response(new Blob(['video'], { type: 'video/mp4' }))
  })
  const settings = { baseUrl: 'https://www.hfsyapi.cn', apiKey: 'test' }
  const base = { prompt: 'test', seconds: 5, size: '9:16' }
  await assert.rejects(() => api.generateRemoteVideo({ ...settings, model: 'minimax-h3' }, base), /视频参数不符合模型要求/)
  await api.generateRemoteVideo({ ...settings, model: 'minimax-h3' }, { ...base, referenceImages: ['https://cdn.example.test/image.png'], referenceAudios: ['https://cdn.example.test/voice.mp3'] })
  await api.generateRemoteVideo({ ...settings, model: 'kling-o3' }, { ...base, size: 'square' })
  await assert.rejects(api.generateRemoteVideo({ ...settings, model: 'Doubao-Seedance-2.0-fast' }, {
    ...base, mode: 'first_last_frame', firstFrame: 'https://cdn.example.test/first.png', lastFrame: 'https://cdn.example.test/last.png',
    resolution: '720p', generateAudio: false, referenceAudios: ['asset://reviewed-audio'],
  }), /此模型已移除/)
  assert.deepEqual(bodies[0], { model: 'minimax-h3', prompt: 'test', duration: 5, orientation: 'portrait', images: ['https://cdn.example.test/image.png'], audios: ['https://cdn.example.test/voice.mp3'] })
  assert.equal(bodies[1].orientation, 'square')
  assert.equal(bodies.length, 2)
  assert.equal(api.hfsyVideoLimits('sd-2.5-1080').images, 30)
  assert.equal(api.hfsyVideoLimits('wan-3.0-720').maxSeconds, 30)
})

test('HFSY Flash fixed uses its documented limits, native create/query and exclusive frame fields', async (t) => {
  browserGlobal(t,'window',{setTimeout:(callback,delay)=>setTimeout(callback,delay<10_000?0:delay),clearTimeout})
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init={})=>{
    calls.push({url:String(url),method:init.method??'GET',body:init.body&&JSON.parse(init.body)})
    if(init.method==='POST')return Response.json({id:'fixed-task',status:'IN_PROGRESS'})
    if(String(url).includes('video/query'))return Response.json({success:true,data:{id:'fixed-task',status:'completed',result_url:'https://cdn.example.test/fixed.mp4'}})
    return new Response('video',{headers:{'Content-Type':'video/mp4'}})
  })
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'sd-2.5-flash-720-fixed'}
  const options={prompt:'安静的风景',seconds:4,size:'16:9',aspectRatio:'16:9',mode:'text2video'}
  const limits=api.hfsyVideoLimits(settings.model)
  assert.deepEqual([limits.images,limits.videos,limits.audios,limits.prompt,limits.minSeconds,limits.maxSeconds],[10,5,5,10000,4,30])
  assert.equal(api.isModelAutoEnabled({...settings,id:settings.model,name:settings.model,capability:'video'}),true)
  await assert.rejects(api.generateRemoteVideo(settings,{...options,seconds:31}),{detail:/4–30/})
  await assert.rejects(api.generateRemoteVideo(settings,{...options,aspectRatio:'21:9'}),{detail:/不支持/})
  assert.equal(calls.length,0)
  const result=await api.generateRemoteVideo(settings,options)
  assert.equal(result.taskId,'fixed-task')
  assert.deepEqual(calls.slice(0,2).map(x=>[x.url,x.method]),[['/hfsy/v1/video/create','POST'],['/hfsy/v1/video/query?id=fixed-task','GET']])
  assert.deepEqual(calls[0].body,{model:settings.model,prompt:options.prompt,duration:4,ratio:'16:9',orientation:'landscape'})
  calls.length=0
  await api.generateRemoteVideo(settings,{...options,mode:'first_last_frame',firstFrame:'https://cdn.example.test/first.png',lastFrame:'https://cdn.example.test/last.png'})
  assert.deepEqual(calls[0].body,{model:settings.model,prompt:options.prompt,duration:4,start_image_url:'https://cdn.example.test/first.png',end_image_url:'https://cdn.example.test/last.png'})
  const rules=api.videoReferenceRules(settings.baseUrl,settings.model)
  assert.equal(rules.totals.maxVideoSeconds,15)
  assert.deepEqual(rules.media({kind:'video',publicUrl:'https://cdn.example.test/ref.mp4'}).seconds,[3,10])
  assert.equal(api.videoReferenceRules(settings.baseUrl,'minimax-h3').frames,false)
  assert.equal(api.hfsyVideoLimits('sd-2.5-4k').videos,10)
  assert.equal(api.videoEditingCapabilities(settings.baseUrl,'sd-2.5-4k').supported,true)
  assert.equal(api.hfsyVideoLimits('sd-2-vip-1080').videos,3)
})

test('Seedance 2.5 sends 21:9 for generation and adaptive for frame-based requests on Ark and HFSY', async (t) => {
  const bodies = []
  const resultUrl = 'https://cdn.example.test/result.mp4'
  const firstFrame = 'https://cdn.example.test/first.png'
  const lastFrame = 'https://cdn.example.test/last.png'
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    if (init?.method === 'POST') {
      bodies.push(JSON.parse(init.body))
      return Response.json({ id: 'test-task', status: 'succeeded', result_url: resultUrl, content: { video_url: resultUrl } })
    }
    return new Response('video', { headers: { 'content-type': 'video/mp4' } })
  })
  const base = { prompt: 'A wide shot', seconds: 5, size: '1680x720', resolution: '720p', aspectRatio: '21:9' }
  const ark = { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', apiKey: 'test', model: 'doubao-seedance-2-5-260628' }
  const hfsy = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test', model: 'sd-2.5-720' }
  assert.ok(api.hfsyVideoLimits(hfsy.model).ratios.includes('21:9'))
  for (const settings of [ark, hfsy]) {
    assert.equal(api.seedance25FollowsFirstFrame(settings.model, 'first_last_frame'), true)
    await api.generateRemoteVideo(settings, { ...base, mode: 'text2video' })
    await api.generateRemoteVideo(settings, { ...base, mode: 'image_reference', referenceImages: [firstFrame] })
    await api.generateRemoteVideo(settings, { ...base, mode: 'image2video', firstFrame })
    await api.generateRemoteVideo(settings, { ...base, mode: 'first_last_frame', firstFrame, lastFrame })
    assert.deepEqual(bodies.slice(-4).map(({ ratio }) => ratio), settings === ark ? ['21:9', '21:9', 'adaptive', 'adaptive'] : ['21:9', '21:9', undefined, undefined])
    await assert.rejects(() => api.generateRemoteVideo(settings, {
      ...base, mode: 'first_last_frame', firstFrame, lastFrame, referenceAudios: ['https://cdn.example.test/audio.mp3'],
    }), (error) => /不能与全模态参考素材混用/.test(error.detail))
  }
  assert.equal(bodies.length, 8)
  assert.deepEqual(bodies[3].content.slice(1).map(({ role }) => role), ['first_frame', 'last_frame'])
  assert.equal(bodies[7].start_image_url, firstFrame)
  assert.equal(bodies[7].end_image_url, lastFrame)
  assert.equal('images' in bodies[7], false)
  assert.equal('orientation' in bodies[7], false)
})

test('Seedance 2.5 gateways use the same frame rule with their own request fields', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(init?.method, 'POST')
    requests.push(JSON.parse(init.body))
    return Response.json({ error: { message: 'Mock stopped after request capture' } }, { status: 400 })
  })
  const options = { prompt: 'test', seconds: 5, size: '1280x720', resolution: '720p', aspectRatio: '21:9' }
  const firstFrame = 'https://cdn.example.test/frame.png'
  for (const settings of [
    { baseUrl: 'https://api.apiyi.com/v1', apiKey: 'test', model: 'dreamina-seedance-2-5-260628' },
    { baseUrl: 'https://api.apimart.ai/v1', apiKey: 'test', model: 'seedance-2.5-flash' },
  ]) {
    await assert.rejects(() => api.generateRemoteVideo(settings, { ...options, mode: 'text2video' }))
    await assert.rejects(() => api.generateRemoteVideo(settings, { ...options, mode: 'image2video', firstFrame }))
  }
  assert.deepEqual(requests.map((body) => body.ratio ?? body.size), ['21:9', 'adaptive', '21:9', 'adaptive'])
  assert.equal(requests[1].content[1].role, 'first_frame')
  assert.equal(requests[3].image_with_roles[0].role, 'first_frame')
  assert.equal(api.seedance25FollowsFirstFrame('seedance2.5', 'image2video'), true)
  assert.equal(api.seedance25FollowsFirstFrame('video-2.5', 'image2video'), false)
  assert.equal(api.seedance25FollowsFirstFrame('seedance-2.0', 'image2video'), false)
})

test('Grok Imagine Image 2.0 uses official aspect ratios and accepted quality values', () => {
  const base = 'https://api.x.ai/v1'
  const model = 'grok-imagine-image-2.0'
  assert.deepEqual(api.getImageModelCapabilities(base, model).qualities, ['auto', 'low', 'medium'])
  assert.deepEqual(api.resolveImageModelOptions(base, model, { aspectRatio: '21:9', resolution: '2K', detail: 'high' }), {
    aspectRatio: '21:9', resolution: '2K', detail: 'auto', output: 'png',
  })
})

test('new vendor adapters use native video paths and archive the completed result', async (t) => {
  const requests = []
  const win = { setTimeout: (run) => setTimeout(run, 0), clearTimeout }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = String(url)
    requests.push({ path, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined })
    const result = 'https://cdn.example.test/video.mp4'
    if (path === '/provider/ark/api/v3/contents/generations/tasks') return Response.json({ id: 'ark-1' })
    if (path.endsWith('/tasks/ark-1')) return Response.json({ status: 'succeeded', content: { video_url: result } })
    if (path.endsWith('/videos/generations')) return Response.json({ request_id: 'xai-1' })
    if (path.endsWith('/videos/xai-1')) return Response.json({ status: 'done', video: { url: result } })
    if (path === '/provider/minimax/v2/video_generation') return Response.json({ task: { id: 'mini-1', status: 'processing' } })
    if (path.endsWith('/query/video_generation/mini-1')) return Response.json({ task: { status: 'succeeded', content: { url: result } } })
    return new Response(new Blob(['video'], { type: 'video/mp4' }))
  })
  globalThis.window = win
  try {
    const options = { prompt: 'test', seconds: 5, size: '3:4', aspectRatio: '3:4', resolution: '720p' }
    const ark = await api.generateRemoteVideo({ baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', apiKey: 'test', model: 'doubao-seedance-2-0-260128' }, { ...options, mode: 'image2video', firstFrame: 'https://cdn.example.test/first.png' })
    assert.equal(ark.taskId, 'ark-1')
    assert.deepEqual(requests[0].body.content[1], { type: 'image_url', image_url: { url: 'https://cdn.example.test/first.png' }, role: 'first_frame' })
    const grok = await api.generateRemoteVideo({ baseUrl: 'https://api.x.ai/v1', apiKey: 'test', model: 'grok-imagine-video-1.5' }, options)
    assert.equal(grok.taskId, 'xai-1')
    assert.equal(requests.find(({ path }) => path.endsWith('/videos/generations')).body.aspect_ratio, '3:4')
    const mini = await api.generateRemoteVideo({ baseUrl: 'https://api.minimaxi.com/v1', apiKey: 'test', model: 'MiniMax-H3' }, { ...options, aspectRatio: '16:9' })
    assert.equal(mini.taskId, 'mini-1')
    assert.equal(requests.find(({ path }) => path.endsWith('/v2/video_generation')).body.ratio, '16:9')
  } finally { delete globalThis.window }
})

test('vendor catalog supports Grok image requests and does not offer retired presets', async (t) => {
  const { API_PROVIDER_PRESETS, API_PROVIDER_CHOICES } = await import(providers)
  assert.deepEqual(API_PROVIDER_PRESETS.slice(0, 2).map(({ id }) => id), ['hfsy', 'grsai'])
  assert.equal(API_PROVIDER_CHOICES.some(({ id }) => id === 'xai' || id === 'apimart'), false)
  assert.equal(API_PROVIDER_CHOICES.find(({ id }) => id === 'grsai').featured, undefined)
  assert.equal(API_PROVIDER_PRESETS.some(({ id }) => id === 'evolink'), false)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([String(url), JSON.parse(init.body)])
    return Response.json({ data: [{ url: 'https://cdn.example.test/image.png' }] })
  })
  const config = { prompt: 'test', count: 2, aspectRatio: '3:4', resolution: '2K' }
  await api.generateRemoteImages({ baseUrl: 'https://api.x.ai/v1', apiKey: 'test', model: 'grok-imagine-image-2.0' }, config)
  assert.deepEqual(calls[0], ['https://api.x.ai/v1/images/generations', { model: 'grok-imagine-image-2.0', prompt: 'test', n: 2, aspect_ratio: '3:4', resolution: '2k', quality: 'auto', response_format: 'b64_json' }])
})

test('OpenAI GPT Image sends official size and quality fields for manual and automatic framing', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    requests.push(JSON.parse(init.body))
    return Response.json({ data: [{ url: 'https://cdn.example.test/image.png' }] })
  })
  const settings = { baseUrl: 'https://api.openai.com/v1', apiKey: 'test', model: 'gpt-image-2' }
  const options = { prompt: 'test', count: 1, detail: 'high' }
  await api.generateRemoteImages(settings, { ...options, aspectRatio: '9:16', resolution: '1K' })
  await api.generateRemoteImages(settings, { ...options, aspectRatio: 'auto', resolution: 'auto' })
  const premium = 'gpt-image-2.5-flare'
  assert.deepEqual(api.getImageModelCapabilities(settings.baseUrl, premium).qualities, ['auto', 'low', 'medium', 'high', 'xhigh', 'max'])
  await api.generateRemoteImages({ ...settings, model: premium }, { ...options, aspectRatio: '9:16', resolution: '1K', detail: 'xhigh' })
  assert.deepEqual(requests, [
    { model: settings.model, prompt: 'test', n: 1, size: '1024x1824', quality: 'high' },
    { model: settings.model, prompt: 'test', n: 1, size: 'auto', quality: 'high' },
    { model: premium, prompt: 'test', n: 1, size: '1024x1824', quality: 'xhigh' },
  ])
})

test('Grok video reference modes enforce model-specific limits', () => {
  const baseUrl = 'https://api.x.ai/v1'
  assert.match(api.videoReferenceSettingsIssue(baseUrl, 'grok-imagine-video-1.5', 'image_reference', 15, 0, '1080p'), /720p/)
  assert.match(api.videoReferenceSettingsIssue(baseUrl, 'grok-imagine-video', 'image_reference', 11, 0, '720p'), /10 秒/)
  assert.match(api.videoReferenceSettingsIssue(baseUrl, 'grok-imagine-video-1.5-lite', 'image_reference', 5, 0, '720p'), /Lite/)
  assert.equal(api.videoReferenceSettingsIssue(baseUrl, 'grok-imagine-video-1.5-lite', 'image2video', 5, 0, '1080p'), undefined)
  assert.deepEqual(api.videoModeLimits(baseUrl, 'grok-imagine-video-1.5', 'image_reference').resolutions, ['480p', '720p'])
  assert.equal(api.videoModeLimits('https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-omni-1.2-flash', 'first_last_frame').maxSeconds, 10)
})

test('OpenAI image edits upload the original and PNG mask in the same multipart request', async (t) => {
  const source = 'https://cdn.example.test/original.png'
  const openai = { baseUrl: 'https://api.openai.com/v1', apiKey: 'test', model: 'gpt-image-2.5-flare' }
  const mask = new Blob(['mask bytes'], { type: 'image/png' })
  let body
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === source) return new Response(new Blob(['original bytes'], { type: 'image/png' }))
    assert.equal(String(url), 'https://api.openai.com/v1/images/edits')
    body = init.body
    return Response.json({ data: [{ url: 'https://cdn.example.test/result.png' }] })
  })
  globalThis.window = { setTimeout, clearTimeout }
  try {
    await api.generateRemoteImages(openai, { prompt: 'edit this region', count: 1, referenceImages: [source], editMask: mask })
    assert.equal(await body.get('image[]').text(), 'original bytes')
    assert.equal(body.get('mask').type, 'image/png')
    assert.equal(await body.get('mask').text(), 'mask bytes')
    await assert.rejects(api.generateRemoteImages({ ...openai, baseUrl: 'https://proxy.example.test/v1' }, { prompt: 'edit this region', count: 1, referenceImages: [source], editMask: mask }), /无法使用图像蒙版/)
  } finally { delete globalThis.window }
})

test('HFSY image edits preserve interrupted gateway responses for safe recovery without resubmitting', async (t) => {
  browserGlobal(t, 'window', { setTimeout, clearTimeout })
  const source = 'blob:https://disylab.invalid/reference'
  const settings = { baseUrl: 'https://apigo.hfsyapi.cn/v1', apiKey: 'test', model: 'gpt-image-2.5' }
  const options = { prompt: 'Enlarge the subject', count: 1, referenceImages: [source] }
  let submissions = 0
  const responses = [
    new Response(JSON.stringify({ error: { message: 'Failed to perform, curl: (18) transfer closed with outstanding read data remaining' } }), { status: 503, headers: { 'x-request-id': 'gateway-request-1' } }),
    new Response(new ReadableStream({ start(controller) { controller.error(new Error('socket closed')) } }), { status: 502 }),
  ]
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === source) return new Response(new Blob(['png bytes'], { type: 'image/png' }))
    assert.equal(String(url), '/hfsy/v1/images/edits')
    assert.equal(init.method, 'POST')
    submissions++
    return responses.shift()
  })
  for (const expectedStatus of [503, 502]) {
    const before = submissions
    await assert.rejects(() => api.generateRemoteImages(settings, options), error => {
      assert.equal(error.category, 'network')
      assert.equal(error.status, expectedStatus, error.detail)
      assert.match(error.message, /结果待核对/)
      assert.match(error.detail, /不要直接重复生成/)
      if (expectedStatus === 503) assert.equal(error.requestId, 'gateway-request-1')
      return true
    })
    assert.equal(submissions, before + 1)
  }
})

test('HFSY GPT Image 2.5 Sunburst accepts a local reference for transparent PNG edits', async t => {
  browserGlobal(t, 'window', { setTimeout, clearTimeout })
  const source = 'blob:https://disylab.invalid/local-reference'
  const settings = { baseUrl: 'https://apigo.hfsyapi.cn/v1', apiKey: 'test', model: 'gpt-image-2.5-sunburst' }
  assert.equal(api.supportsHfsyLocalTransparentEdit(settings.baseUrl, settings.model), true)
  assert.equal(api.supportsHfsyLocalTransparentEdit(settings.baseUrl, 'seedream-5.0-pro'), false)
  let submitted = 0
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === source) return new Response(new Blob(['reference'], { type: 'image/png' }))
    assert.equal(String(url), '/hfsy/v1/images/edits')
    assert.equal(init.body.get('background'), 'transparent')
    assert.equal(init.body.get('output_format'), 'png')
    assert.equal(init.body.get('image').type, 'image/png')
    submitted++
    return Response.json({ data: [{ url: 'https://example.test/result.png' }] })
  })
  const images = await api.generateRemoteImages(settings, { prompt: 'Keep the logo', count: 1, output: 'transparent-png', referenceImages: [source] })
  assert.equal(submitted, 1)
  assert.equal(images.length, 1)
})

test('local editing encodes matching source and mask sizes and clears the selected region', async () => {
  const { prepareMaskedImageEdit } = await import(asModule(await compile('./imageEditMask.ts')))
  const frames = []
  const circles = []
  let closed = false
  const context = {
    drawImage() {}, clearRect() {}, fillRect() {}, beginPath() {}, fill() {},
    arc(x, y, radius) { circles.push({ x, y, radius, operation: this.globalCompositeOperation }) },
  }
  const canvas = {
    width: 0, height: 0,
    getContext: () => context,
    toBlob(callback, type) {
      frames.push([this.width, this.height, type])
      callback(new Blob(['PNG'], { type }))
    },
  }
  const previousBitmap = globalThis.createImageBitmap
  const previousDocument = globalThis.document
  globalThis.createImageBitmap = async () => ({ width: 1000, height: 500, close: () => { closed = true } })
  globalThis.document = { createElement: () => canvas }
  try {
    await prepareMaskedImageEdit(new Blob(), [{ x: 25, y: 75, radius: 8 }])
    assert.deepEqual(frames, [[1000, 500, 'image/png'], [1000, 500, 'image/png']])
    assert.deepEqual(circles, [{ x: 250, y: 375, radius: 40, operation: 'destination-out' }])
    assert.equal(closed, true)
  } finally {
    if (previousBitmap === undefined) delete globalThis.createImageBitmap
    else globalThis.createImageBitmap = previousBitmap
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  }
})

test('Ark Seedream 5.5 and 5.0 Pro/Flash expose 1.5K and send a preset for automatic framing', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    requests.push(JSON.parse(init.body))
    return Response.json({ data: [{ url: 'https://cdn.example.test/image.png' }] })
  })
  const baseUrl = 'https://ark.cn-beijing.volces.com/api/v3'
  for (const model of ['doubao-seedream-5-5-261028', 'doubao-seedream-5-0-pro-260628', 'doubao-seedream-5-0-flash-260915']) {
    const capabilities = api.getImageModelCapabilities(baseUrl, model)
    assert.deepEqual(capabilities.resolutions, ['2K', '1.5K', '1K'])
    assert.equal(capabilities.images, 10)
    await api.generateRemoteImages({ baseUrl, apiKey: 'test', model }, { prompt: 'a wide landscape', count: 1, aspectRatio: 'auto', resolution: '1.5K' })
  }
  assert.deepEqual(requests.map(({ size }) => size), ['1.5K', '1.5K', '1.5K'])
})

test('Jimeng extracts its device flow and model choices without accepting other authorization hosts', async () => {
  const { parseJimengChallenge, parseJimengModelHelp } = await import(jimeng)
  const plain = 'verification_uri: https://jimeng.jianying.com/passport/open/scan_user_code?user_code=mock\nuser_code: MOCK-1234\ndevice_code: dev-mock'
  const parsed = parseJimengChallenge(plain)
  assert.equal(new URL(parsed.url).pathname, '/ai-tool/cli-auth')
  assert.equal(parsed.userCode, 'MOCK-1234')
  assert.equal(parsed.deviceCode, 'dev-mock')
  assert.equal(parseJimengChallenge(plain.replace('jimeng.jianying.com', 'example.test')), undefined)
  const images = parseJimengModelHelp('Supported combinations:\n- model_version: 3.0, 4.7, 5.0Pro\n- ratio: 1:1', 'image')
  assert.deepEqual(images.map(({ id, capability }) => [id, capability]), [['3.0', 'image'], ['4.7', 'image'], ['5.0Pro', 'image']])
})

test('HFSY requires public media URLs before submitting a task', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('unexpected request') })
  for (const firstFrame of ['data:image/png;base64,AAAA', 'blob:http://localhost/image', 'http://169.254.169.254/frame.png', 'http://localhost./frame.png']) {
    await assert.rejects(() => api.generateRemoteVideo({ baseUrl: 'https://api.hfsyapi.cn/v1', apiKey: 'test', model: 'sd-2-mini-720' }, {
      prompt: 'test', seconds: 6, size: '720x1280', mode: 'image2video', firstFrame,
    }), /HFSY 仅支持公网素材链接/)
  }
  assert.equal(calls, 0)
})

test('legacy HFSY reference storage remains compatible and its links expire automatically', async (t) => {
  const endpoint = 'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets'
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')
  const objects = new Map()
  const env = { HFSY_REFERENCE_ASSETS: {
    async put(key, value, { expirationTtl, metadata }) {
      assert.equal(expirationTtl, 14_400)
      objects.set(key, { value, metadata })
    },
    async getWithMetadata(key) {
      return objects.get(key) ?? { value: null, metadata: null }
    },
  } }
  const route = (request) => referenceAssets({ request, env })
  let submittedUrl
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === endpoint) return route(new Request(url, init))
    if (String(url) === 'https://www.hfsyapi.cn/v1/models') {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-key')
      return Response.json({ data: [{ id: 'sd-2-fast-720' }] })
    }
    if (String(url).endsWith('/video/create')) {
      submittedUrl = JSON.parse(init.body).images[0]
      const reference = await route(new Request(submittedUrl))
      assert.equal(reference.status, 200)
      assert.equal(reference.headers.get('content-type'), 'image/png')
      assert.deepEqual(Buffer.from(await reference.arrayBuffer()), png)
      return Response.json({ id: 'task-with-local-image', status: 'SUCCESS', result_url: 'https://media.aixinai.net/result.mp4' })
    }
    if (String(url).includes('result.mp4')) return new Response('video', { headers: { 'content-type': 'video/mp4' } })
    throw new Error('Unexpected request')
  })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test-key', model: 'sd-2-fast-720' }
  const uploaded = await route(new Request(endpoint, { method: 'POST', headers: { authorization: 'Bearer test-key', 'content-type': 'image/png', 'x-disylab-hfsy-base': settings.baseUrl }, body: png }))
  const { url } = await uploaded.json()
  assert.equal(objects.size, 1)
  await api.generateRemoteVideo(settings, { prompt: 'test', seconds: 6, size: '1280x720', mode: 'image2video', firstFrame: url })
  assert.equal(submittedUrl, url)
  for (const item of objects.values()) item.metadata.expiresAt = Date.now() - 1
  assert.equal((await route(new Request(url))).status, 404)
})

test('HFSY rejects unsupported duration and video references before network calls', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected network') })
  for (const options of [
    { seconds: 4, mode: 'text2video' },
    { seconds: 6, mode: 'all_reference', referenceVideo: 'https://www.qixinai.net/ref.mp4' },
  ]) {
    await assert.rejects(() => api.generateRemoteVideo({ baseUrl: 'https://www.hfsyapi.cn', apiKey: 'test', model: 'minimax-h3' }, {
      prompt: 'test', size: '720x1280', ...options,
    }), /参数不符合模型要求/)
  }
  assert.equal(api.hfsyVideoLimits('sd-2.5-720').images, 30)
  assert.equal(api.hfsyVideoLimits('sd-2.5-720').videos, 10)
  assert.equal(api.hfsyVideoLimits('minimax-h3').images, 9)
  assert.equal(api.hfsyVideoLimits('unknown'), undefined)
})

test('HFSY submits text, image, frame, image-reference and mixed-material routes with public URLs', async (t) => {
  const bodies = []
  let frameAdminLog
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).includes('/video/create')) {
      bodies.push(JSON.parse(init.body))
      return Response.json({ id: `task-${bodies.length}`, status: 'SUCCESS', result_url: `https://media.aixinai.net/${bodies.length}.mp4` })
    }
    return new Response(new Blob(['video'], { type: 'video/mp4' }), { headers: { 'content-type': 'video/mp4' } })
  })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test', model: 'sd-2-mini-720' }
  const base = { prompt: 'test', seconds: 5, size: '720x1280' }
  await api.generateRemoteVideo(settings, { ...base, mode: 'text2video' })
  await api.generateRemoteVideo(settings, { ...base, mode: 'image2video', firstFrame: 'https://cdn.example.com/first.png' })
  await api.generateRemoteVideo(settings, { ...base, mode: 'first_last_frame', firstFrame: 'https://cdn.example.com/first.png', lastFrame: 'https://cdn.example.com/last.png' })
  await api.generateRemoteVideo(settings, { ...base, mode: 'first_last_frame', firstFrame: 'https://cdn.example.com/same.png', lastFrame: 'https://cdn.example.com/same.png', captureAdminLog: (log) => { frameAdminLog = log } })
  await api.generateRemoteVideo(settings, { ...base, mode: 'image_reference', referenceImages: ['https://cdn.example.com/a.png', 'https://cdn.example.com/b.png'] })
  await api.generateRemoteVideo(settings, { ...base, mode: 'all_reference', referenceImages: ['https://cdn.example.com/a.png'], referenceVideos: ['https://cdn.example.com/motion.mp4'] })
  await api.generateRemoteVideo(settings, { ...base, size: '3:4', mode: 'text2video' })
  assert.equal('images' in bodies[0], false)
  assert.equal('watermark' in bodies[0], false, 'SD-2 routes through jimeng_cli and rejects a watermark field')
  assert.deepEqual(bodies[1].images, ['https://cdn.example.com/first.png'])
  assert.deepEqual(bodies[2].images, ['https://cdn.example.com/first.png', 'https://cdn.example.com/last.png'])
  assert.deepEqual(bodies[3].images, ['https://cdn.example.com/same.png', 'https://cdn.example.com/same.png'])
  assert.deepEqual(bodies[4].images, ['https://cdn.example.com/a.png', 'https://cdn.example.com/b.png'])
  assert.deepEqual(bodies[5].videos, ['https://cdn.example.com/motion.mp4'])
  assert.equal(bodies[6].orientation, 'portrait')
  assert.equal(JSON.parse(frameAdminLog.requestJson).referenceImageCount, 2)
})

test('HFSY stops immediately on documented asynchronous failure states', async (t) => {
  browserGlobal(t, 'window', { setTimeout(callback) { callback(); return 1 }, clearTimeout() {} })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1
    if (calls === 1) return Response.json({ id: 'failed-task', status: 'queued' })
    return Response.json({ id: 'failed-task', status: 'FAILURE', fail_reason: 'vendor rejected material' })
  })
  await assert.rejects(() => api.generateRemoteVideo({ baseUrl: 'https://api.hfsyapi.cn/v1', apiKey: 'test', model: 'sd-2-mini-720' }, {
    prompt: 'test', seconds: 5, size: '9:16', mode: 'text2video',
  }), (error) => {
    assert.match(error.message, /HFSY 视频生成失败/)
    assert.match(error.detail, /vendor rejected material/)
    return true
  })
  assert.equal(calls, 2)
})

test('Seedance families expose and submit their own defaults and limits', async (t) => {
  assert.deepEqual(api.seedanceVideoDefaults('doubao-seedance-1-0-lite-i2v-250428'), {
    resolutions: ['480p', '720p'], ratios: ['auto', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9'], minDuration: 2, maxDuration: 12, defaultDuration: 5, defaultRatio: '16:9', defaultResolution: '720p', defaultGenerateAudio: false,
  })
  assert.equal(api.seedanceVideoDefaults('doubao-seedance-1-5-pro-251215').defaultRatio, 'auto')
  assert.equal(api.seedanceVideoDefaults('Seedance 1.0 Pro').defaultImageRatio, 'auto')
  assert.deepEqual(api.seedanceVideoDefaults('seedance2.0fast').resolutions, ['480p', '720p'])
  assert.deepEqual(api.seedanceVideoDefaults('seedance-v2.0').resolutions, ['480p', '720p', '1080p', '4k'])
  assert.equal(api.seedanceVideoDefaults('dreamina-seedance-2-0-fast-260128').maxDuration, 15)
  assert.equal(api.seedanceVideoDefaults('dreamina-seedance-2-5-260628').maxDuration, 30)
  const bodies = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).includes('/contents/generations/tasks')) {
      bodies.push(JSON.parse(init.body))
      return Response.json({ id: `seedance-${bodies.length}`, status: 'succeeded', content: { video_url: `https://cdn.example.com/seedance-${bodies.length}.mp4` } })
    }
    return new Response(new Blob(['video'], { type: 'video/mp4' }))
  })
  await api.generateRemoteVideo({ baseUrl: 'https://api.apiyi.com/v1', apiKey: 'key', model: 'doubao-seedance-1-0-lite-i2v-250428' }, { prompt: 'x', seconds: 1, size: '16:9', resolution: '720p' })
  await api.generateRemoteVideo({ baseUrl: 'https://api.apiyi.com/v1', apiKey: 'key', model: 'dreamina-seedance-2-0-fast-260128' }, { prompt: 'x', seconds: 99, size: 'adaptive', resolution: '1080p' })
  await api.generateRemoteVideo({ baseUrl: 'https://api.apiyi.com/v1', apiKey: 'key', model: 'dreamina-seedance-2-5-260628' }, { prompt: 'x', seconds: 99, size: 'adaptive', resolution: '720p' })
  assert.equal(bodies[0].duration, 2)
  assert.equal('generate_audio' in bodies[0], false)
  assert.equal(bodies[1].resolution, '720p')
  assert.equal(bodies[1].duration, 15)
  assert.equal(bodies[1].ratio, 'adaptive')
  assert.equal(bodies[1].generate_audio, true)
  assert.equal(bodies[2].duration, 30)
})

test('custom OpenAI-compatible bases preserve explicit paths and parse nested model catalogues', async (t) => {
  let calledUrl = ''
  t.mock.method(globalThis, 'fetch', async (url) => {
    calledUrl = String(url)
    return Response.json({ result: { list: [{ model_name: 'gpt-5.4', display_name: 'GPT 5.4' }] } })
  })
  const models = await api.fetchRemoteModels({ baseUrl: 'https://gateway.example.com/v1', apiKey: 'key' })
  assert.equal(calledUrl, 'https://gateway.example.com/v1/models')
  assert.deepEqual(models.map((model) => model.id), ['gpt-5.4'])
})

test('custom text API accepts array content and SSE chunks', async (t) => {
  const responses = [
    Response.json({ choices: [{ message: { content: [{ type: 'text', text: 'array result' }] } }] }),
    new Response('data: {"choices":[{"delta":{"content":"stream "}}]}\n\ndata: {"choices":[{"delta":{"content":"result"}}]}\n\ndata: [DONE]\n', { headers: { 'content-type': 'text/event-stream' } }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  const settings = { baseUrl: 'https://gateway.example.com/v1', apiKey: 'key', model: 'gpt-5.4' }
  assert.equal(await api.generateRemoteText(settings, 'hello'), 'array result')
  assert.equal(await api.generateRemoteText(settings, 'hello'), 'stream result')
})

test('custom text API supports copied Responses and native Anthropic Messages endpoints', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) })
    if (String(url).endsWith('/responses')) return Response.json({ output: [{ content: [{ type: 'output_text', text: 'responses ok' }] }] })
    return Response.json({ content: [{ type: 'text', text: 'messages ok' }] })
  })
  assert.equal(await api.generateRemoteText({ baseUrl: 'https://gateway.example.com/v1/responses', apiKey: 'key', model: 'gpt-next' }, 'hello'), 'responses ok')
  assert.equal(await api.generateRemoteText({ baseUrl: 'https://api.anthropic.com/v1/messages', apiKey: 'anthropic-key', model: 'claude-next' }, 'hello'), 'messages ok')
  assert.equal(requests[0].url, 'https://gateway.example.com/v1/responses')
  assert.equal(requests[0].body.input, 'hello')
  assert.equal(requests[1].url, 'https://api.anthropic.com/v1/messages')
  assert.equal(requests[1].headers.get('x-api-key'), 'anthropic-key')
  assert.equal(requests[1].headers.has('authorization'), false)
  assert.equal(requests[1].body.max_tokens, 4096)
})

test('custom text API preserves endpoint queries, configurable auth and native Anthropic images', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) })
    return Response.json({ content: [{ type: 'text', text: 'ok' }] })
  })
  await api.generateRemoteText({
    baseUrl: 'https://azure.example.com/openai/deployments/demo/chat/completions?api-version=2026-01-01',
    apiKey: 'azure-key', authMode: 'api-key', model: 'deployment-model',
  }, 'hello')
  await api.generateRemoteText({ baseUrl: 'https://api.anthropic.com', apiKey: 'anthropic-key', model: 'claude-next' }, 'describe', {
    referenceImages: ['https://cdn.example.com/reference.png'],
  })
  assert.equal(requests[0].url, 'https://azure.example.com/openai/deployments/demo/chat/completions?api-version=2026-01-01')
  assert.equal(requests[0].headers.get('api-key'), 'azure-key')
  assert.equal(requests[0].headers.has('authorization'), false)
  assert.equal(requests[1].url, 'https://api.anthropic.com/v1/messages')
  assert.deepEqual(requests[1].body.messages[0].content[1], { type: 'image', source: { type: 'url', url: 'https://cdn.example.com/reference.png' } })
})

test('external timeout reasons remain visible without claiming a local deadline', () => {
  const error = api.normalizeGenerationError(new DOMException('模型响应超时', 'TimeoutError'))
  assert.equal(error.category, 'network')
  assert.match(error.message, /接口或连接报告超时/)
  assert.match(error.detail, /模型响应超时/)
})

test('text API errors inside HTTP 200 are failures with provider request IDs', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { message: 'upstream overloaded', code: 'overloaded' } }, { headers: { 'x-request-id': 'upstream-123' } }))
  await assert.rejects(api.generateRemoteText({ baseUrl: 'https://gateway.example.com', apiKey: 'key', model: 'gpt-next' }, 'hello'), (error) => {
    assert.equal(error.category, 'api')
    assert.equal(error.requestId, 'upstream-123')
    assert.match(error.detail, /upstream overloaded/)
    return true
  })
})

test('insufficient credits preserve the real provider reason and error code for HTTP and wrapped errors', async (t) => {
  const settings = { baseUrl: 'https://gateway.example.com', apiKey: 'key', model: 'gpt-next' }
  for (const response of [
    Response.json({ error: { code: 'insufficient_quota', message: '余额不足，请充值后重试' } }, { status: 429, headers: { 'x-request-id': 'credit-http' } }),
    Response.json({ success: false, message: '余额不足，请充值后重试', code: 'insufficient_quota' }),
    Response.json({ data: { error: { code: 'insufficient_quota', message: 'Insufficient balance' } } }),
  ]) {
    t.mock.method(globalThis, 'fetch', async () => response)
    await assert.rejects(api.generateRemoteText(settings, 'hello'), error => {
      assert.equal(error.category, 'api')
      assert.match(error.message, /余额或可用额度不足/)
      assert.match(error.detail, /insufficient_quota/)
      assert.match(error.detail, /余额不足|Insufficient balance/)
      return true
    })
  }
})

test('image and video creation preserve balance errors even with HTTP 200', async (t) => {
  const settings = { baseUrl: 'https://gateway.example.com', apiKey: 'key', model: 'test-model' }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code: 'insufficient_quota', message: '余额不足，请充值' } }, { headers: { 'x-request-id': 'media-credit' } }))
  for (const request of [
    () => api.generateRemoteImages(settings, { prompt: 'test', count: 1, size: '1024x1024' }),
    () => api.generateRemoteVideo(settings, { prompt: 'test', seconds: 5, size: '16:9', mode: 'text2video' }),
  ]) {
    await assert.rejects(request(), error => {
      assert.equal(error.category, 'api')
      assert.match(error.message, /余额或可用额度不足/)
      assert.match(error.detail, /insufficient_quota/)
      assert.equal(error.requestId, 'media-credit')
      return true
    })
  }
})

test('malformed text JSON retains response diagnostics and is classified as an API response issue', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{"broken":', { headers: { 'content-type': 'application/json', 'x-request-id': 'broken-123' } }))
  await assert.rejects(api.generateRemoteText({ baseUrl: 'https://gateway.example.com', apiKey: 'key', model: 'gpt-next' }, 'hello'), (error) => {
    assert.equal(error.category, 'api')
    assert.equal(error.status, 200)
    assert.equal(error.requestId, 'broken-123')
    assert.match(error.detail, /broken/)
    return true
  })
})

test('text SSE is recognized even when a gateway sends the wrong content type', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('data: {"choices":[{"delta":{"content":"正常回复"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'application/json' } }))
  assert.equal(await api.generateRemoteText({ baseUrl: 'https://gateway.example.com', apiKey: 'key', model: 'gpt-next' }, 'hello'), '正常回复')
})

test('timeouts while reading the response body retain the original cancellation reason', async (t) => {
  const controller = new AbortController()
  const timeout = new DOMException('本地等待上限', 'TimeoutError')
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => { controller.abort(timeout); throw new DOMException('body aborted', 'AbortError') },
  }))
  await assert.rejects(api.generateRemoteText({ baseUrl: 'https://gateway.example.com', apiKey: 'key', model: 'gpt-next' }, 'hello', { signal: controller.signal }), error => error === timeout)
})

test('SSE failures and malformed events never return partial text as a successful result', async (t) => {
  const settings = { baseUrl: 'https://gateway.example.com', apiKey: 'key', model: 'gpt-next' }
  let logs = []
  for (const tail of ['{"type":"response.failed","response":{"error":{"message":"overloaded"}}}', '{"broken":']) {
    t.mock.method(globalThis, 'fetch', async () => new Response(`data: {"choices":[{"delta":{"content":"partial"}}]}\n\ndata: ${tail}\n\n`, { headers: { 'content-type': 'text/event-stream', 'x-request-id': 'stream-123' } }))
    await assert.rejects(api.generateRemoteText(settings, 'hello', { captureAdminLog: log => logs.push(log) }), (error) => {
      assert.equal(error.category, 'api')
      assert.equal(error.requestId, 'stream-123')
      return true
    })
  }
  assert.deepEqual(logs.map(log => log.resultType), ['failed', 'failed'])
})

test('Responses SSE prefers the completed text instead of duplicating deltas', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response([
    'data: {"type":"response.output_text.delta","delta":"hel"}',
    'data: {"type":"response.output_text.delta","delta":"lo"}',
    'data: {"type":"response.output_text.done","text":"hello"}',
    'data: [DONE]',
    '',
  ].join('\n\n'), { headers: { 'content-type': 'text/event-stream' } }))
  assert.equal(await api.generateRemoteText({ baseUrl: 'https://gateway.example.com/v1/responses', apiKey: 'key', model: 'gpt-next' }, 'hello'), 'hello')
})

test('custom auth modes are used consistently for image and video requests', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    requests.push({ url: String(url), headers: new Headers(init.headers) })
    if (String(url).endsWith('/images/generations')) return Response.json({ data: [{ url: 'https://cdn.example.com/image.png' }] })
    if (String(url).endsWith('/videos')) return Response.json({ id: 'video-auth-task', status: 'succeeded', url: 'https://cdn.example.com/video.mp4' })
    return new Response(new Blob(['video'], { type: 'video/mp4' }))
  })
  await api.generateRemoteImages({ baseUrl: 'https://gateway.example.com/v1', apiKey: 'google-key', authMode: 'x-goog-api-key', model: 'image-model' }, {
    prompt: 'image', count: 1,
  })
  await api.generateRemoteVideo({ baseUrl: 'https://gateway.example.com/v1', apiKey: 'azure-key', authMode: 'api-key', model: 'video-model' }, {
    prompt: 'video', seconds: 5, size: '16:9', mode: 'text2video',
  })
  assert.equal(requests[0].headers.get('x-goog-api-key'), 'google-key')
  assert.equal(requests[0].headers.has('authorization'), false)
  assert.equal(requests[1].headers.get('api-key'), 'azure-key')
  assert.equal(requests[1].headers.has('authorization'), false)
})

test('HFSY unwraps the image relay URL and surfaces provider parameter rejection', async (t) => {
  let body
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    body = JSON.parse(init.body)
    return Response.json({ success: false, message: '图片 1 格式不支持' })
  })
  await assert.rejects(() => api.generateRemoteVideo({ baseUrl: 'https://api.hfsyapi.cn/v1', apiKey: 'test', model: 'sd-2-mini-720' }, {
    prompt: 'test', seconds: 6, size: '720x1280', mode: 'image2video',
    firstFrame: '/apiyi/media?url=https%3A%2F%2Fwww.qixinai.net%2Fframe.png',
  }), (error) => {
    assert.match(error.message, /拒绝了生成参数/)
    assert.match(error.detail, /格式不支持/)
    return true
  })
  assert.deepEqual(body.images, ['https://www.qixinai.net/frame.png'])
  assert.equal(body.ratio, '9:16')
})

test('archive reader routes existing Qixinai URLs through the relay and preserves original bytes', async (t) => {
  browserGlobal(t, 'window', { setTimeout, clearTimeout, location: { href: 'http://localhost/' } })
  const original = new Blob(['original-image-bytes'], { type: 'image/png' })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    return new Response(original)
  })
  const url = 'https://www.qixinai.net/image.png?signature=private'
  const image = await api.readImageSourceBlob(url)
  assert.deepEqual(calls, [`/apiyi/media?url=${encodeURIComponent(url)}`])
  assert.equal(await image.text(), await original.text())
})

for (const host of ['38c0cdaab27ccdf82263188fbcf94809.r2.cloudflarestorage.com', 'pub-a98e4d27479c4297afc750e61fd14050.r2.dev', 'pub-ff594ec3a397435b94c6fdc09d2ff442.r2.dev', 'pub-036db8a645bc44729a9db7958383141b.r2.dev']) {
test(`R2 generated images and saved references use the media relay with the original signed URL: ${host}`,async t=>{
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  const source=`https://${host}/image/result.png?X-Amz-Signature=test-only&X-Amz-Expires=3600`
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push(String(url))
    if(String(url).includes('/image/create'))return Response.json({status:'completed',images:[{url:source}]})
    assert.equal(init.cache,'no-store')
    if(calls.filter(url=>url.includes('/apiyi/media')).length===1)throw new TypeError('Failed to fetch')
    return new Response(new Blob(['stored image'],{type:'image/png'}))
  })
  const [image]=await api.generateRemoteImages({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test',model:'gpt-image-2'},{prompt:'draw',count:1})
  const relay=`/apiyi/media?url=${encodeURIComponent(source)}`
  assert.equal(image.url,relay)
  assert.equal(await (await api.readImageSourceBlob(source)).text(),'stored image')
  assert.deepEqual(calls.slice(1),[relay,relay])
})
}

test('saved public R2 previews recover through the real relay and remain reusable without generation or upload', async t => {
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  const source='https://pub-ff594ec3a397435b94c6fdc09d2ff442.r2.dev/images/preview.png'
  const relay=`/apiyi/media?url=${encodeURIComponent(source)}`
  const bytes=Buffer.from('89504e470d0a1a0a','hex'),calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const path=String(url);calls.push(path)
    assert.ok(!init?.method || init.method==='GET')
    if(path===relay)return mediaRelay({request:new Request(new URL(path,'http://localhost'))})
    assert.equal(path,source)
    assert.equal(new Headers(init.headers).has('authorization'),false)
    return new Response(bytes,{headers:{'content-type':'image/png'}})
  })
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test',model:'gpt-image-2'}
  const result=await api.readRecoverableImage({settings,sourceUrl:relay})
  assert.deepEqual(Buffer.from(await result.blob.arrayBuffer()),bytes)
  assert.equal(await api.publishHfsyReferenceImage(settings,result.sourceUrl),source)
  assert.deepEqual(calls,[relay,source])
})

test('direct signed image retries never append cache-busting query parameters',async t=>{
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  const source='https://cdn.example.test/result.png?signature=private-test'
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url)=>{calls.push(String(url));if(calls.length===1)throw new TypeError('Failed to fetch');return new Response(new Blob(['image'],{type:'image/png'}))})
  await api.readImageSourceBlob(source)
  assert.deepEqual(calls,[source,source])
})

test('archive reader repairs mislabeled GIF and PNG MIME types without re-encoding', async (t) => {
  browserGlobal(t, 'window', { setTimeout, clearTimeout, location: { href: 'http://localhost/' } })
  const samples = [
    { bytes: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), type: 'image/gif' },
    { bytes: Buffer.from('89504e470d0a1a0a', 'hex'), type: 'image/png' },
  ]
  let next = 0
  t.mock.method(globalThis, 'fetch', async () => new Response(samples[next++].bytes, { headers: { 'Content-Type': 'application/octet-stream' } }))
  for (const { bytes, type } of samples) {
    const result = await api.readImageSourceBlob('https://example.test/image')
    assert.equal(result.type, type)
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes)
  }
})

test('local stored image bytes can be prepared without fetching an external or blob URL', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('must not fetch') })
  browserGlobal(t, 'createImageBitmap', async () => ({ width: 10, height: 10, close() {} }))
  browserGlobal(t, 'FileReader', class {
    readAsDataURL(blob) {
      void blob.arrayBuffer().then((bytes) => {
        this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`
        this.onload()
      })
    }
  })
  const blob = new Blob(['saved-bytes'], { type: 'image/png' })
  assert.equal(await api.prepareReferenceImageForRequest(blob), `data:image/png;base64,${Buffer.from('saved-bytes').toString('base64')}`)
})

test('reference read errors report the host without leaking signed URL parameters', async (t) => {
  browserGlobal(t, 'window', { setTimeout, clearTimeout, location: { href: 'http://localhost/' } })
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(() => api.prepareReferenceImageForRequest('https://www.qixinai.net/image.png?signature=private', undefined, '参考图1'), (error) => {
    assert.match(error.detail, /www\.qixinai\.net/)
    assert.match(error.detail, /同源媒体转发/)
    assert.match(error.detail, /尚未发送/)
    assert.doesNotMatch(error.detail, /signature|private/)
    return true
  })
})

test('HFSY Nano Banana reads Gemini fileData.fileUri generation results', () => {
  const payload = {
    candidates: [{
      content: {
        parts: [{
          fileData: { mimeType: 'image/png', fileUri: 'https://www.qixinai.net/generated/nano-banana.png' },
        }],
      },
    }],
  }
  assert.deepEqual(api.extractImageUrlsFromAdminResult(JSON.stringify(payload)), ['https://www.qixinai.net/generated/nano-banana.png'])
})

test('GRS AI model catalogue uses the host-root getModelList control endpoint', async (t) => {
  let calledUrl = ''
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calledUrl = String(url)
    assert.equal(init?.method, 'POST')
    return Response.json({
      code: 0,
      data: {
        list: [
          { name: 'gpt-image-2', desc: 'image model', maintenance: '' },
          { name: 'gpt-5.4', desc: 'text model', maintenance: '' },
          { name: 'offline-model', maintenance: '维护中' },
        ],
      },
    })
  })
  const models = await api.fetchRemoteModels({ baseUrl: 'https://grsai.dakka.com.cn/v1', apiKey: 'test-key' })
  assert.equal(calledUrl, 'https://grsai.dakka.com.cn/client/serverGrsai/getModelList')
  assert.deepEqual(models.map((model) => model.id), ['gpt-5.4', 'gpt-image-2'])
  assert.equal(models.find((model) => model.id === 'gpt-image-2')?.capability, 'image')
  assert.equal(models.find((model) => model.id === 'gpt-5.4')?.capability, 'text')
  assert.equal(api.isModelAutoEnabled(models.find((model) => model.id === 'gpt-5.4')), true)
})

test('GRS AI model catalogue fails clearly when getModelList is unavailable', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }))
  await assert.rejects(
    () => api.fetchRemoteModels({ baseUrl: 'https://grsaiapi.com/v1', apiKey: 'test-key' }),
    /GRS AI 当前模型目录不可用/,
  )
})

test('completed videos retry relay without provider auth and reject error documents', async (t) => {
  browserGlobal(t, 'window', { setTimeout, clearTimeout, location: { href: 'http://localhost/' } })
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    requests.push({ url: String(url), authorization: new Headers(init.headers).get('x-disylab-media-authorization') })
    if (requests.length === 1) return new Response('forbidden', { status: 403, headers: { 'content-type': 'text/plain' } })
    return new Response(new Blob(['video-bytes'], { type: 'video/mp4' }), { headers: { 'content-type': 'video/mp4' } })
  })
  const blob = await api.downloadGeneratedVideoBlob('https://cdn.aixinai.net/result.mp4', { authorization: 'Bearer key' })
  assert.equal(await blob.text(), 'video-bytes')
  assert.equal(requests[0].authorization, 'Bearer key')
  assert.equal(requests[1].authorization, null)
  assert.match(requests[0].url, /^\/apiyi\/media\?url=/)
})

test('GRS AI balance reports the current API key limit instead of the account pool', async (t) => {
  let calledUrl = ''
  let requestBody
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calledUrl = String(url)
    requestBody = JSON.parse(init.body)
    return Response.json({ code: 0, data: { credits: 30000 } })
  })
  const credits = await api.fetchProviderCredits({ baseUrl: 'https://grsai.dakka.com.cn/v1', apiKey: 'limited-key' })
  assert.equal(calledUrl, 'https://grsai.dakka.com.cn/client/openapi/getAPIKeyCredits')
  assert.deepEqual(requestBody, { apiKey: 'limited-key' })
  assert.equal(credits.amount, 30000)
  assert.equal(credits.scope, 'api-key')
})

test('GRS AI balance falls back to the shared account pool for an unlimited key', async (t) => {
  const calledUrls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calledUrls.push(String(url))
    return calledUrls.length === 1
      ? Response.json({ code: 0, data: { credits: 0 } })
      : Response.json({ code: 0, data: { credits: '608575' } })
  })
  const credits = await api.fetchProviderCredits({ baseUrl: 'https://grsai.dakka.com.cn/v1', apiKey: 'shared-key' })
  assert.deepEqual(calledUrls, [
    'https://grsai.dakka.com.cn/client/openapi/getAPIKeyCredits',
    'https://grsai.dakka.com.cn/client/common/getCredits?apikey=shared-key',
  ])
  assert.equal(credits.amount, 608575)
  assert.equal(credits.scope, 'account')
})

test('video recovery reopens an expired result with the original vendor and never resubmits', async (t) => {
  const requests = []
  browserGlobal(t, 'window', {
    location: { href: 'http://localhost/' },
    setTimeout: (callback) => setTimeout(callback, 0),
    clearTimeout,
  })
  const oldUrl = 'https://old.example.test/clip.mp4'
  const newUrl = 'https://new.example.test/clip.mp4'
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    url = String(url)
    requests.push([url, init.method ?? 'GET', new Headers(init.headers).get('authorization')])
    if (url === '/provider/xai/v1/videos/task-42') return Response.json({ status: 'done', video: { url: newUrl } })
    if (url === `/apiyi/media?url=${encodeURIComponent(newUrl)}`) return new Response('full video', { headers: { 'Content-Type': 'video/mp4' } })
    return new Response('expired', { status: 403 })
  })
  const result = await api.readRecoverableVideo({
    sourceUrl: oldUrl, taskId: 'task-42',
    settings: { baseUrl: 'https://api.x.ai/v1', model: 'grok-imagine-video-1.5', apiKey: 'vendor-key' },
  })
  assert.equal(result.sourceUrl, newUrl)
  assert.equal(await result.blob.text(), 'full video')
  assert.ok(requests.every(([, method]) => method === 'GET'))
  assert.deepEqual(requests.filter(([, , authorization]) => authorization), [['/provider/xai/v1/videos/task-42', 'GET', 'Bearer vendor-key']])
})

test('video recovery uses each provider task and content route with the original authentication mode', async (t) => {
  const requests = []
  const fixtures = {
    'https://example.test/v1/videos/task-a': { status: 'completed' },
    'https://api.minimaxi.com/v1/query/video_generation?task_id=task-a': { status: 'success', file_id: 'file-a' },
    'https://api.minimaxi.com/v1/files/retrieve?file_id=file-a': { file: { download_url: 'https://media.example.test/full.mp4' } },
    'https://api.apiyi.com/v1/tasks/task-a': { status: 'succeeded', output: { video_url: 'https://media.example.test/full.mp4' } },
    'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks/task-a': { status: 'succeeded', content: { video_url: 'https://media.example.test/full.mp4' } },
  }
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    url = String(url)
    requests.push([url, init.method ?? 'GET', new Headers(init.headers)])
    if (url in fixtures) return Response.json(fixtures[url])
    if (url === 'https://media.example.test/full.mp4' || url.endsWith('/videos/task-a/content')) {
      return new Response('video', { headers: { 'Content-Type': 'video/mp4' } })
    }
    throw new Error(`Unexpected URL ${url}`)
  })
  for (const [baseUrl, model] of [
    ['https://example.test/v1', 'custom-video'],
    ['https://api.minimaxi.com/v1', 'MiniMax-Hailuo-02'],
    ['https://api.apiyi.com/v1', 'wan2.6'],
    ['https://ark.cn-beijing.volces.com/api/v3', 'doubao-seedance'],
  ]) {
    const result = await api.recoverGeneratedVideoTask({ baseUrl, model, apiKey: 'provider-key', authMode: 'x-api-key' }, 'task-a')
    assert.equal(await result.blob.text(), 'video')
  }
  assert.ok(requests.every(([, method]) => method === 'GET'))
  assert.equal(requests[1][2].get('x-api-key'), 'provider-key')
  assert.ok(requests.filter(([url]) => url === 'https://media.example.test/full.mp4').every(([, , headers]) => !headers.has('authorization') && !headers.has('x-api-key')))
})

test('video downloads reject partial responses and can read local blob URLs without a relay', async (t) => {
  browserGlobal(t, 'window', {
    location: { href: 'http://localhost/' },
    setTimeout: (callback) => setTimeout(callback, 0),
    clearTimeout,
  })
  const seen = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    seen.push(String(url))
    if (String(url).startsWith('blob:')) return new Response('local video', { headers: { 'Content-Type': 'video/mp4' } })
    return new Response('part', { status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-3/100' } })
  })
  assert.equal(await (await api.downloadGeneratedVideoBlob('blob:http://localhost/video')).text(), 'local video')
  assert.deepEqual(seen, ['blob:http://localhost/video'])
  await assert.rejects(() => api.downloadGeneratedVideoBlob('https://cdn.example.test/video.mp4'), (error) => {
    assert.match(error.detail, /partial-video/)
    return true
  })
})

test('HFSY publishes a local MP4 before creating an omni video task and serves byte ranges', async (t) => {
  const endpoint = 'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets'
  const video = Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex')
  const assets = new Map()
  const env = { HFSY_REFERENCE_ASSETS: {
    async put(key, value, { metadata }) { assets.set(key, { value, metadata }) },
    async getWithMetadata(key) { return assets.get(key) ?? { value: null, metadata: null } },
  } }
  const route = (request) => referenceAssets({ request, env })
  let submitted = false
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === endpoint) return route(new Request(url, init))
    if (String(url) === 'https://www.hfsyapi.cn/v1/models') return Response.json({ data: [{ id: 'sd-2-fast-480' }] })
    if (String(url).endsWith('/video/create')) {
      const body = JSON.parse(init.body)
      const published = body.videos[0]
      const full = await route(new Request(published))
      assert.equal(full.headers.get('content-type'), 'video/mp4')
      assert.deepEqual(Buffer.from(await full.arrayBuffer()), video)
      const part = await route(new Request(published, { headers: { Range: 'bytes=4-7' } }))
      assert.equal(part.status, 206)
      assert.equal(part.headers.get('content-range'), 'bytes 4-7/24')
      assert.equal(await part.text(), 'ftyp')
      const invalid = await route(new Request(published, { headers: { Range: 'bytes=200-' } }))
      assert.equal(invalid.status, 416)
      submitted = true
      return Response.json({ id: 'task-local-video', status: 'SUCCESS', result_url: 'https://media.aixinai.net/result.mp4' })
    }
    if (String(url).includes('result.mp4')) return new Response('video', { headers: { 'content-type': 'video/mp4' } })
    throw new Error('Unexpected request')
  })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test-key', model: 'sd-2-fast-480' }
  const published = await api.publishHfsyVideoReferenceVideo(settings, new Blob([video], { type: 'video/mp4' }))
  await api.generateRemoteVideo(settings, { prompt: 'test', seconds: 8, size: '1008x480', aspectRatio: '21:9', resolution: '480p', mode: 'all_reference', referenceVideos: [published] })
  assert.equal(submitted, true)
})

test('HFSY local video preflight enforces the relay format and upload size', async () => {
  const { referenceMediaIssue } = await import(asModule(await compile('./referenceMediaValidation.ts')))
  const rules = api.videoReferenceRules('https://api.hfsyapi.cn/v1', 'sd-2-fast-480')
  const local = rules.media({ kind: 'video', mediaId: 'local-clip' })
  assert.equal(local.publicOnly, false)
  assert.equal(local.requireReadable, true)
  assert.match(referenceMediaIssue({ type:'video/webm' }, local), /MP4、MOV/)
  assert.match(referenceMediaIssue({ type:'video/mp4', bytes:25 * 1024 ** 2 }, local), /24 MB/)
  assert.equal(referenceMediaIssue({ type:'video/mp4', bytes:4 * 1024 ** 2, duration:5 }, local), undefined)
  const remote = rules.media({ kind: 'video', publicUrl:'https://example.test/video.mp4' })
  assert.equal(referenceMediaIssue({ type:'video/mp4', bytes:25 * 1024 ** 2, duration:5 }, remote), undefined)
})

test('reference rules report model limits with the actual image or video dimensions', async () => {
  const { referenceMediaIssue } = await import(asModule(await compile('./referenceMediaValidation.ts')))
  const ark = api.videoReferenceRules('https://ark.cn-beijing.volces.com/api/v3', 'doubao-seedance-2.0')
  assert.match(referenceMediaIssue({ width: 2700, height: 900 }, ark.media({ kind: 'image' })), /宽高比须在 0.4 到 2.5/)
  assert.equal(referenceMediaIssue({ width: 1200, height: 900 }, ark.media({ kind: 'image' })), undefined)
  assert.match(referenceMediaIssue({ width: 640, height: 480, duration: 5 }, ark.media({ kind: 'video' })), /总像素数须在 407,696 到 8,295,044/)
  const hfsy = api.videoReferenceRules('https://www.hfsyapi.cn/v1', 'minimax-h3')
  assert.equal(hfsy.videos, 0)
  assert.equal(hfsy.minImages, 1)
  assert.match(referenceMediaIssue({ width: 900, height: 900, bytes: 21 * 1024 ** 2 }, hfsy.media({ kind: 'image' })), /不能超过 20 MB/)
  assert.equal(api.videoReferenceRules('https://grsaiapi.com/v1', 'minimax-h3').frames, false)
  assert.equal(api.videoReferenceRules('https://api.x.ai/v1', 'grok-imagine-video-1.5').videos, 0)
})

test('HFSY Nano Banana 2.1 hosts a local logo and submits one native request, never the Imagen-only route', async (t) => {
  mockImageFileReader(t)
  browserGlobal(t, 'window', { setTimeout, clearTimeout })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (String(url).startsWith('data:')) return new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { headers:{ 'Content-Type':'image/png' } })
    calls.push({ url:String(url), body:init.body && JSON.parse(init.body) })
    if (String(url).endsWith('/files/image-upload')) return Response.json({ success:true, data:{ url:'https://cdn.example.test/logo.png' } })
    assert.equal(String(url), '/hfsy/v1/image/create')
    return Response.json({ status:'completed', images:[{ url:'https://example.test/character.png' }] })
  })
  const result = await api.generateRemoteImages(
    { baseUrl:'https://www.hfsyapi.cn/v1', apiKey:'mock', model:'nano-banana-2.1' },
    { prompt:'character sheet', count:1, aspectRatio:'16:9', resolution:'2K', referenceImages:['data:image/png;base64,iVBORw0KGgo=','https://example.test/style.png'] },
  )
  assert.equal(result[0].url, 'https://example.test/character.png')
  assert.deepEqual(calls.map(call=>call.url), ['/hfsy/v1/files/image-upload','/hfsy/v1/image/create'])
  assert.deepEqual(calls[1].body, { model:'nano-banana-2.1', prompt:'character sheet', size:'2048x1152', reference_images:['https://cdn.example.test/logo.png','https://example.test/style.png'] })
})

test('HFSY Seedream 5.5 exposes 1K/2K and six references and sends a native image request', async (t) => {
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test', model: 'seedream-5.5' }
  const caps = api.getHfsyImageCapabilities(settings.baseUrl, settings.model)
  assert.deepEqual(caps.resolutions, ['1K','2K'])
  assert.equal(caps.images, 6)
  assert.equal(api.imageReferenceRules(settings.baseUrl, settings.model).totals.maxImageBytes, 25 * 1024 ** 2)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push([String(url), JSON.parse(init.body)])
    return Response.json({ status: 'completed', images: [{ url: 'https://example.test/output.png' }] })
  })
  const options = { prompt: 'draw', count: 1, aspectRatio: '16:9', resolution: '2K', referenceImages: ['https://example.test/reference.png'] }
  await assert.rejects(() => api.generateRemoteImages(settings, { ...options, referenceImages: Array(7).fill(options.referenceImages[0]) }), { detail: /最多支持 6 张参考图/ })
  assert.equal(requests.length, 0)
  assert.deepEqual((await api.generateRemoteImages(settings, options)).map(({ url }) => url), ['https://example.test/output.png'])
  assert.deepEqual(requests, [[
    'https://www.hfsyapi.cn/v1/image/create',
    { model: settings.model, prompt: 'draw', size: '2048x1152', reference_images: options.referenceImages },
  ]])
})


const hfsySeedream55Tiers = [
  ['seedream-5.5-1.5k', '1.5K', { '1:1':'1536x1536', '16:9':'1920x1080', '21:9':'2268x972', '9:16':'1080x1920', '4:3':'1728x1296', '3:4':'1296x1728' }],
  ['seedream-5.5-2k', '2K', { '1:1':'2048x2048', '16:9':'2560x1440', '21:9':'3024x1296', '9:16':'1440x2560', '4:3':'2304x1728', '3:4':'1728x2304' }],
  ['seedream-5.5-3k', '3K', { '1:1':'2880x2880', '16:9':'3840x2160', '21:9':'4368x1872', '9:16':'2160x3840', '4:3':'3264x2448', '3:4':'2448x3264' }],
]

test('HFSY fixed Seedream 5.5 tiers expose their exact choices and stay separate in model discovery', async () => {
  const { parseRemoteModelCatalog } = await import(catalog)
  const models = parseRemoteModelCatalog({ data: hfsySeedream55Tiers.map(([id]) => ({ id })) })
  assert.equal(models.length, 3)
  for (const [model, resolution, sizes] of hfsySeedream55Tiers) {
    const capabilities = api.getImageModelCapabilities('https://www.hfsyapi.cn/v1', model)
    assert.deepEqual(capabilities.resolutions, [resolution])
    assert.deepEqual(capabilities.ratios, Object.keys(sizes))
    assert.deepEqual(capabilities.outputs, ['png'])
    assert.deepEqual(capabilities.qualities, [])
    assert.equal(capabilities.images, 6)
    assert.equal(capabilities.customRatio, false)
    assert.equal(api.isHfsySeedream55Model('https://www.hfsyapi.cn/v1', model), true)
    assert.equal(api.isHfsySeedream55Model('https://other-provider.test/v1', model), false)
    assert.equal(api.isModelAutoEnabled(models.find(({ id }) => id === model)), true)
    const rules = api.imageReferenceRules('https://www.hfsyapi.cn/v1', model)
    assert.equal(rules.count, 6)
    assert.equal(rules.media({ kind: 'image', mediaId: 'local' }).upload, true)
    assert.equal(rules.media({ kind: 'image', publicUrl: 'https://example.test/ref.png' }).upload, false)
    const normalized = api.resolveImageModelOptions('https://www.hfsyapi.cn/v1', model, { aspectRatio:'3:2', resolution:'4K', detail:'high', output:'transparent-png' })
    assert.equal(normalized.resolution, resolution)
    assert.equal(normalized.aspectRatio, '4:3')
    assert.equal(normalized.output, 'png')
    assert.equal(normalized.detail, undefined)
    assert.equal(api.getHfsyImageCapabilities('https://other-provider.test/v1', model), undefined)
  }
})

test('HFSY fixed Seedream 5.5 tiers send all 18 documented pixel sizes through image/create', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url:String(url), method:init.method, auth:new Headers(init.headers).get('Authorization'), body:JSON.parse(init.body) })
    return Response.json({ status:'completed', images:[{ url:'https://example.test/output.png' }] })
  })
  for (const [model, resolution, sizes] of hfsySeedream55Tiers) {
    for (const [aspectRatio, size] of Object.entries(sizes)) {
      const result = await api.generateRemoteImages({ baseUrl:'https://www.hfsyapi.cn/v1', apiKey:'mock', model }, { prompt:'draw', count:1, aspectRatio, resolution, detail:'high', output:'png' })
      assert.equal(result[0].url, 'https://example.test/output.png')
      assert.deepEqual(requests.at(-1), { url:'https://www.hfsyapi.cn/v1/image/create', method:'POST', auth:'Bearer mock', body:{ model, prompt:'draw', size } })
    }
  }
  assert.equal(requests.length, 18)
})

test('HFSY fixed Seedream 5.5 tiers reject invalid prompts, excess references and undocumented outputs before uploading', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('must not submit') })
  for (const [model] of hfsySeedream55Tiers) {
    const settings = { baseUrl:'https://www.hfsyapi.cn/v1', apiKey:'mock', model }
    for (const [patch, detail] of [
      [{ prompt:'  ' }, /1–5000/], [{ prompt:'字'.repeat(5001) }, /1–5000/],
      [{ referenceImages:Array(7).fill('data:image/png;base64,iVBORw0KGgo=') }, /最多支持 6/],
      [{ output:'transparent-png' }, /没有提供/], [{ output:'gif' }, /没有提供/],
    ]) await assert.rejects(api.generateRemoteImages(settings, { prompt:'draw', count:1, ...patch }), { detail })
  }
  assert.equal(calls, 0)
})

test('HFSY fixed Seedream 5.5 tiers upload local references once, preserve reference order and poll only the accepted task', async (t) => {
  mockImageFileReader(t)
  browserGlobal(t, 'window', { setTimeout:(callback, delay) => setTimeout(callback, delay < 10_000 ? 0 : delay), clearTimeout })
  const calls = [], taskIds = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (String(url).startsWith('data:')) return new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { headers:{ 'Content-Type':'image/png' } })
    calls.push({ url:String(url), method:init.method ?? 'GET', body:init.body && JSON.parse(init.body) })
    if (String(url).endsWith('/files/image-upload')) return Response.json({ success:true, data:{ url:'https://cdn.example.test/hosted.png' } })
    if (init.method === 'POST') return Response.json({ id:'task_seedream', status:'queued', images:[], error:null })
    return Response.json({ id:'task_seedream', status:'completed', images:[{ url:'https://example.test/output.png', revised_prompt:'a drawing' }], error:null })
  })
  for (const [model, resolution, sizes] of hfsySeedream55Tiers) {
    const offset = calls.length
    const settings = { baseUrl:'https://www.hfsyapi.cn/v1', apiKey:'mock', model }
    await api.generateRemoteImages(settings, { prompt:'draw', count:1, aspectRatio:'16:9', resolution:'4K', referenceImages:['https://example.test/existing.png', 'data:image/png;base64,iVBORw0KGgo='], onTaskId:id => taskIds.push(id) }).catch(error => assert.fail(error.detail || error.message))
    const batch = calls.slice(offset)
    assert.deepEqual(batch.map(({ url, method }) => [url, method]), [
      ['/hfsy/v1/files/image-upload', 'POST'],
      ['/hfsy/v1/image/create', 'POST'],
      ['/hfsy/v1/image/query/task_seedream', 'GET'],
    ])
    assert.equal(batch[0].body.base64, 'iVBORw0KGgo=')
    assert.deepEqual(batch[1].body, { model, prompt:'draw', size:sizes['16:9'], reference_images:['https://example.test/existing.png', 'https://cdn.example.test/hosted.png'] })
    assert.equal(api.resolveImageModelOptions(settings.baseUrl, model, {}).resolution, resolution)
  }
  assert.deepEqual(taskIds, Array(3).fill('task_seedream'))
})

test('HFSY fixed Seedream 5.5 tiers stop before creation when hosting authentication fails', async (t) => {
  mockImageFileReader(t)
  browserGlobal(t, 'window', { setTimeout, clearTimeout })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).startsWith('data:')) return new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { headers:{ 'Content-Type':'image/png' } })
    calls.push(String(url))
    return Response.json({ error:{ message:'Invalid token' } }, { status:401 })
  })
  await assert.rejects(api.generateRemoteImages({ baseUrl:'https://www.hfsyapi.cn/v1', apiKey:'mock', model:'seedream-5.5-3k' }, { prompt:'draw', count:1, referenceImages:['data:image/png;base64,iVBORw0KGgo='] }), { detail:/生成尚未提交/ })
  assert.deepEqual(calls, ['/hfsy/v1/files/image-upload'])
})

test('HFSY H3 preflight and relay accept JPEG bytes from old records with missing or incorrect MIME', async (t) => {
  mockImageFileReader(t)
  const { checkReferenceMedia, imageMimeFromBytes } = await import(referenceMediaModule)
  const baseUrl = 'https://www.hfsyapi.cn/v1'
  const model = 'minimax-h3'
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])
  const media = { kind: 'image', mediaId: 'old-image' }
  const uploaded = 'https://media.example.test/official-reference.jpg'
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'https://www.hfsyapi.cn/v1/files/image-upload')
    assert.equal(new Headers(init.headers).get('Content-Type'), 'application/json')
    const body = JSON.parse(init.body)
    assert.equal(body.mime_type, 'image/jpeg')
    assert.deepEqual(new Uint8Array(Buffer.from(body.base64, 'base64')), bytes)
    assert.equal(body.filename, 'reference.jpg')
    return Response.json({ success: true, data: { url: uploaded } })
  })
  for (const type of ['', 'application/octet-stream', 'image/jpg', 'image/png']) {
    const stored = new Blob([bytes], { type })
    assert.equal(await imageMimeFromBytes(stored), 'image/jpeg')
    assert.equal(await checkReferenceMedia([media], api.videoReferenceRules(baseUrl, model).media, async () => stored, new AbortController().signal), undefined)
    assert.equal(await api.publishHfsyReferenceImage({ baseUrl, apiKey: 'mock' }, stored), uploaded)
  }
})

test('preflight skips unavailable remote measurements and keeps relay rules separate from Ark', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }))
  const { checkReferenceMedia } = await import(referenceMediaModule)
  const ark = api.videoReferenceRules('https://ark.cn-beijing.volces.com/api/v3', 'doubao-seedance-2.0')
  const remote = { kind: 'image', url: 'https://example.test/preview', publicUrl: 'https://example.test/source' }
  assert.equal(await checkReferenceMedia([remote], ark.media, async () => undefined, new AbortController().signal), undefined)
  const hfsy = api.videoReferenceRules('https://www.hfsyapi.cn/v1', 'doubao-seedance-2.0')
  assert.equal(hfsy.media({ kind: 'image' }).ratio, undefined)
  assert.equal(hfsy.media({ kind: 'video' }).pixels, undefined)
  const apiYi = api.videoReferenceRules('https://api.apiyi.com/v1', 'doubao-seedance-2.0')
  assert.equal(apiYi.media({ kind: 'video' }).pixels, undefined)
  const hfsy25 = api.videoReferenceRules('https://www.hfsyapi.cn/v1', 'sd-2.5-720')
  assert.deepEqual(hfsy25.media({ kind: 'image' }).ratio, [0.4, 2.5])
  assert.deepEqual(hfsy25.media({ kind: 'image' }).side, [300, 6000])
  assert.equal(hfsy25.media({ kind: 'video' }).pixels, undefined)
  const officialH3 = api.videoReferenceRules('https://api.minimaxi.com/v1', 'MiniMax-H3')
  assert.deepEqual(officialH3.media({ kind: 'image' }).side, [256, 5760])
  assert.equal(api.videoReferenceRules('https://www.hfsyapi.cn/v1', 'minimax-h3').media({ kind: 'image' }).side, undefined)
  assert.equal(api.videoReferenceRules('https://api.apiyi.com/v1', 'wan2.7-r2v').maxAssets, 5)
  const custom = api.videoReferenceRules('https://example.test/v1', 'provider-specific-model')
  assert.equal(custom.images, undefined)
  assert.equal(custom.videos, undefined)
})

test('APIYI Veo sends both frames under input_reference and recovers binary or linked videos', async (t) => {
  const baseUrl = 'https://api.apiyi.com/v1'
  const settings = { baseUrl, model: 'veo-3.1-landscape-fl', apiKey: 'apiyi-key' }
  const firstFrame = 'https://media.example.test/first'
  const lastFrame = 'https://media.example.test/last'
  const video = 'https://veo-video.gptkey.asia/assets/flow/clip.mp4'
  const calls = []
  browserGlobal(t, 'window', { location: { href: 'http://localhost/' }, setTimeout: (callback) => setTimeout(callback, 0), clearTimeout })
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    url = String(url)
    const headers = new Headers(init.headers)
    calls.push([url, init.method ?? 'GET', headers.get('authorization')])
    if (url === firstFrame) return new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), { headers: { 'Content-Type': 'image/png' } })
    if (url === lastFrame) return new Response(Buffer.from('89504e470d0a1a0a', 'hex'))
    if (url === '/apiyi/veo/v1/videos') {
      assert.equal(headers.get('content-type'), null)
      assert.deepEqual(init.body.getAll('input_reference').map(({ name, type }) => [name, type]), [
        ['frame-1.jpg', 'image/jpeg'], ['frame-2.png', 'image/png'],
      ])
      return Response.json({ id: 'veo-one', status: 'queued' })
    }
    if (url.endsWith('/videos/veo-one')) return Response.json({ status: 'completed' })
    if (url.endsWith('/veo-one/content')) return Response.json({ url: video })
    if (url.endsWith('/veo-two/content') || url === `/apiyi/media?url=${encodeURIComponent(video)}`) {
      assert.equal(headers.has('authorization'), url.endsWith('/content'))
      return new Response('mp4 bytes', { headers: { 'Content-Type': 'video/mp4' } })
    }
    throw new Error(`Unexpected URL ${url}`)
  })
  const taskIds = []
  const options = { prompt: 'test', seconds: 8, size: '1280x720', mode: 'first_last_frame', firstFrame, lastFrame }
  const generated = await api.generateRemoteVideo(settings, { ...options, onTaskId: (id) => taskIds.push(id) })
  assert.deepEqual(taskIds, ['veo-one'])
  assert.equal(generated.sourceUrl, video)
  assert.equal(await generated.blob.text(), 'mp4 bytes')
  assert.equal(await (await api.recoverGeneratedVideoTask(settings, 'veo-two')).blob.text(), 'mp4 bytes')
  await assert.rejects(() => api.generateRemoteVideo({ ...settings, model: 'veo-3.1' }, options), /模式不匹配/)
  assert.equal(calls.filter(([, method]) => method === 'POST').length, 1)
  assert.equal(api.videoReferenceRules(baseUrl, settings.model).framesOnly, true)
  assert.equal(api.videoReferenceRules(baseUrl, 'veo-3.1').textOnly, true)
})

test('constant-rate MP4 metadata enforces the documented FPS without trusting stale MIME', async (t) => {
  const { checkReferenceMedia, readIsoVideoFrameRate, referenceMediaIssue } = await import(referenceMediaModule)
  const box = (type, ...children) => {
    const data = Buffer.concat(children)
    const header = Buffer.alloc(8)
    header.writeUInt32BE(data.byteLength + 8)
    header.write(type, 4, 'ascii')
    return Buffer.concat([header, data])
  }
  const video = (ticks, entries = 1) => {
    const timescale = Buffer.alloc(24)
    timescale.writeUInt32BE(30_000, 12)
    const handler = Buffer.alloc(24)
    handler.write('vide', 8, 'ascii')
    const timing = Buffer.alloc(8 + entries * 8)
    timing.writeUInt32BE(entries, 4)
    timing.writeUInt32BE(45, 8)
    timing.writeUInt32BE(ticks, 12)
    return Buffer.concat([box('ftyp', Buffer.from('isom0000')), box('moov', box('trak',
      box('mdia', box('hdlr', handler), box('mdhd', timescale), box('minf', box('stbl', box('stts', timing)))),
    ))])
  }
  assert.equal(await readIsoVideoFrameRate(new Blob([video(1_200)])), 25)
  assert.equal(await readIsoVideoFrameRate(new Blob([video(2_000, 2)])), undefined)
  const bytes = video(2_000)
  const url = 'https://media.example.test/input.mp4'
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(new Headers(init.headers).get('Range'), 'bytes=0-262143')
    return new Response(bytes, { status: 206, headers: { 'Content-Range': `bytes 0-${bytes.length - 1}/${bytes.length}`, 'Content-Type': 'application/octet-stream' } })
  })
  const rules = api.videoReferenceRules('https://ark.cn-beijing.volces.com/api/v3', 'doubao-seedance-2-0-260128')
  assert.match(await checkReferenceMedia([{ kind: 'video', url, publicUrl: url }], rules.media, async () => undefined, new AbortController().signal), /24 到 60 FPS.*15 FPS/)
  assert.match(referenceMediaIssue({ width: 420, height: 720 }, rules.media({ kind: 'video' })), /407,696 到 8,295,044/)
})

test('Google Omni uploads the reference to Google Files and resumes the Interaction without another POST', async (t) => {
  const origin = 'https://generativelanguage.googleapis.com'
  const settings = { baseUrl: `${origin}/v1beta/openai`, model: 'gemini-omni-1.2-flash', apiKey: 'gemini-key' }
  browserGlobal(t, 'window', { location: { href: 'http://localhost/' }, setTimeout: (callback) => setTimeout(callback, 0), clearTimeout })
  const source = 'blob:http://localhost/omni-reference'
  const upload = `${origin}/upload/v1beta/files?upload_id=mock`
  const interaction = `${origin}/v1beta/interactions`
  const calls = []
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = String(input)
    const headers = new Headers(init.headers)
    calls.push([url, init.method ?? 'GET', headers.get('x-goog-api-key')])
    if (url === source) return new Response('input bytes', { headers: { 'content-type': 'video/mp4' } })
    if (url === `${origin}/upload/v1beta/files`) {
      assert.equal(headers.get('x-goog-upload-header-content-type'), 'video/mp4')
      return new Response('{}', { headers: { 'x-goog-upload-url': upload } })
    }
    if (url === upload) {
      assert.equal(headers.get('x-goog-api-key'), null)
      assert.equal(headers.get('x-goog-upload-command'), 'upload, finalize')
      assert.equal(await init.body.text(), 'input bytes')
      return Response.json({ file: { name: 'files/source-video', state: 'PROCESSING' } })
    }
    if (url === `${origin}/v1beta/files/source-video`) return Response.json({ state: 'ACTIVE' })
    if (url === interaction) {
      const { input, response_format, generation_config, background, store } = JSON.parse(init.body)
      assert.deepEqual(input, [
        { type: 'video', mime_type: 'video/mp4', uri: `${origin}/v1beta/files/source-video` },
        { type: 'text', text: 'test' },
      ])
      assert.deepEqual(response_format, { type: 'video', aspect_ratio: '9:16', duration: '9s', resolution: '1080p', delivery: 'uri' })
      assert.equal(generation_config.video_config.task, 'reference_to_video')
      assert.equal(background && store, true)
      return Response.json({ id: 'v1_omni', status: 'in_progress' })
    }
    if (url === `${interaction}/v1_omni`) return Response.json({
      id: 'v1_omni', status: 'completed', steps: [{ type: 'model_output', content: [{
        type: 'video', mime_type: 'video/mp4', data: Buffer.from('output bytes').toString('base64'),
      }] }],
    })
    if (url === `${interaction}/v1_uri`) return Response.json({
      id: 'v1_uri', status: 'completed', output_video: { uri: `${origin}/v1beta/files/result-video:download?alt=media` },
    })
    if (url === `${origin}/v1beta/files/result-video`) return Response.json({ state: 'ACTIVE' })
    if (url === `${origin}/v1beta/files/result-video:download?alt=media`) return new Response('result bytes', { headers: { 'content-type': 'video/mp4' } })
    throw new Error(`Unexpected URL ${url}`)
  })
  assert.equal(api.inferModelCapability(settings.model), 'video')
  assert.equal(api.isModelAutoEnabled({ ...settings, id: settings.model, name: 'Omni', capability: 'video' }), false)
  assert.match(api.videoReferenceSettingsIssue(settings.baseUrl, settings.model, 'first_last_frame', 12, 0), /3 到 10 秒/)
  assert.match(api.videoReferenceSettingsIssue(settings.baseUrl, settings.model, 'all_reference', 12, 2), /最多可用 1 个/)
  assert.deepEqual(api.videoReferenceRules(settings.baseUrl, settings.model).media({ kind: 'video' }).seconds, [0, 3])
  const tasks = []
  const result = await api.generateRemoteVideo(settings, {
    prompt: 'test', seconds: 9, size: '1080x1920', aspectRatio: '9:16', resolution: '1080p',
    mode: 'all_reference', referenceVideos: [source], onTaskId: (id) => tasks.push(id),
  })
  assert.deepEqual(tasks, ['v1_omni'])
  assert.equal(await result.blob.text(), 'output bytes')
  const before = calls.length
  assert.equal(await (await api.recoverGeneratedVideoTask(settings, result.taskId)).blob.text(), 'output bytes')
  assert.equal(await (await api.recoverGeneratedVideoTask(settings, 'v1_uri')).blob.text(), 'result bytes')
  assert.ok(calls.slice(before).every(([, method]) => method === 'GET'))
  assert.ok(calls.filter(([, , key]) => key).every(([url]) => url.startsWith(origin + '/')))
})

test('xAI video editing accepts local MP4 and uses only the documented edit fields', async (t) => {
  const source = 'blob:http://localhost/xai-reference'
  const clip = Buffer.from('000000146674797069736f6d0000000069736f6d', 'hex')
  const expected = `data:video/mp4;base64,${clip.toString('base64')}`
  browserGlobal(t, 'window', { location: { href: 'http://localhost/' }, setTimeout: (callback) => setTimeout(callback, 0), clearTimeout })
  browserGlobal(t, 'FileReader', class {
    readAsDataURL(blob) {
      void blob.arrayBuffer().then((bytes) => {
        this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`
        this.onload()
      })
    }
  })
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url === source) return new Response(clip, { headers: { 'Content-Type': 'application/octet-stream' } })
    if (url === '/provider/xai/v1/videos/edits') {
      assert.deepEqual(JSON.parse(init.body), { model: 'grok-imagine-video', prompt: 'test', video: { url: expected } })
      return Response.json({ request_id: 'edit-one' })
    }
    if (url === '/provider/xai/v1/videos/edit-one') return Response.json({ status: 'done', video: { url: 'https://vidgen.x.ai/result.mp4' } })
    return new Response('edited bytes', { headers: { 'Content-Type': 'video/mp4' } })
  })
  const settings = { baseUrl: 'https://api.x.ai/v1', model: 'grok-imagine-video', apiKey: 'xai-key' }
  const rules = api.videoReferenceRules(settings.baseUrl, settings.model)
  assert.equal(rules.media({ kind: 'video' }).publicOnly, undefined)
  const result = await api.generateRemoteVideo(settings, { prompt: 'test', seconds: 5, size: '16:9', mode: 'all_reference', referenceVideos: [source] })
  assert.equal(await result.blob.text(), 'edited bytes')
})

test('APIMart uploads the local first frame, saves the task ID and archives the returned video URL', async (t) => {
  const settings = { baseUrl: 'https://api.apimart.ai/v1', model: 'apimart-zoe', apiKey: 'apimart-key' }
  const image = 'blob:http://localhost/apimart-reference'
  const hosted = 'https://media.example.test/first.png'
  const video = 'https://media.example.test/result.mp4'
  const calls = []
  browserGlobal(t, 'window', { location: { href: 'http://localhost/' }, setTimeout: (callback) => setTimeout(callback, 0), clearTimeout })
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    calls.push([url, init.method ?? 'GET'])
    if (url === image) return new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { headers: { 'Content-Type': 'image/png' } })
    if (url === '/provider/apimart/v1/uploads/images?retention_days=3') {
      assert.equal(init.body.get('file').type, 'image/png')
      return Response.json({ data: { url: hosted } })
    }
    if (url === '/provider/apimart/v1/videos/generations') {
      assert.deepEqual(JSON.parse(init.body), {
        model: 'apimart-zoe', prompt: 'test', duration: 8, size: 'adaptive', resolution: '720p',
        image_with_roles: [{ url: hosted, role: 'first_frame' }],
      })
      return Response.json({ code: 200, data: [{ status: 'submitted', task_id: 'task_zoe' }] })
    }
    if (url === '/provider/apimart/v1/tasks/task_zoe') return Response.json({ code: 200, data: { status: 'completed', result: { videos: [{ url: [video] }] } } })
    if (url === `/apiyi/media?url=${encodeURIComponent(video)}`) {
      assert.equal(new Headers(init.headers).get('authorization'), null)
      return new Response('archived video', { headers: { 'Content-Type': 'video/mp4' } })
    }
    throw new Error(`Unexpected URL ${url}`)
  })
  const taskIds = []
  const result = await api.generateRemoteVideo(settings, { prompt: 'test', seconds: 8, size: '1280x720', mode: 'image2video', firstFrame: image, onTaskId: (id) => taskIds.push(id) })
  assert.deepEqual(taskIds, ['task_zoe'])
  assert.equal(await result.blob.text(), 'archived video')
  assert.equal(await (await api.recoverGeneratedVideoTask(settings, result.taskId)).blob.text(), 'archived video')
  assert.equal(calls.filter(([, method]) => method === 'POST').length, 2)
  assert.deepEqual(api.videoReferenceRules(settings.baseUrl, settings.model).media({ kind: 'video' }).pixels, [409600, 8295044])
})

test('Google Nano Banana preflight and native edit use the documented interactions image fields', async (t) => {
  const settings = { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-nano-banana-2.1', apiKey: 'gemini-key' }
  const image = 'blob:http://localhost/google-image'
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64')
  browserGlobal(t, 'window', { location: { href: 'http://localhost/' }, setTimeout, clearTimeout })
  browserGlobal(t, 'FileReader', class {
    readAsDataURL(blob) {
      void blob.arrayBuffer().then((bytes) => {
        this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`
        this.onload()
      })
    }
  })
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url === image) return new Response(Buffer.from(jpeg, 'base64'), { headers: { 'content-type': 'image/png' } })
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions')
    assert.equal(new Headers(init.headers).get('x-goog-api-key'), 'gemini-key')
    assert.deepEqual(JSON.parse(init.body), {
      model: settings.model,
      input: [{ type: 'text', text: 'edit' }, { type: 'image', mime_type: 'image/jpeg', data: jpeg }],
      response_format: { type: 'image', mime_type: 'image/png', image_size: '2K', aspect_ratio: '4:3' },
    })
    return Response.json({ status: 'completed', output_image: { type: 'image', mime_type: 'image/png', data: 'bW9jaw==' } })
  })
  assert.equal(api.imageReferenceRules(settings.baseUrl, settings.model).count, 14)
  const result = await api.generateRemoteImages(settings, { prompt: 'edit', count: 1, referenceImages: [image], resolution: '2K', aspectRatio: '4:3' })
  assert.deepEqual(result, [{ url: 'data:image/png;base64,bW9jaw==' }])
})

test('APIMart uploads a local reference clip before requesting Kling 4 Flash', async (t) => {
  const settings = { baseUrl: 'https://api.apimart.ai/v1', model: 'kling-v4-flash', apiKey: 'apimart-key' }
  const local = 'blob:http://localhost/kling-clip'
  const uploaded = 'https://media.example.test/clip.mp4'
  const resultUrl = 'https://media.example.test/result.mp4'
  const clip = Buffer.from('000000146674797069736f6d0000000069736f6d', 'hex')
  browserGlobal(t, 'window', { location: { href: 'http://localhost/' }, setTimeout: (callback) => setTimeout(callback, 0), clearTimeout })
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url === local) return new Response(clip, { headers: { 'Content-Type': 'application/octet-stream' } })
    if (url === '/provider/apimart/v1/uploads/videos?retention_days=3') {
      assert.equal(init.body.get('file').type, 'video/mp4')
      assert.deepEqual(Buffer.from(await init.body.get('file').arrayBuffer()), clip)
      return Response.json({ url: uploaded })
    }
    if (url === '/provider/apimart/v1/videos/generations') {
      const { video_urls, omni_reference_task_type } = JSON.parse(init.body)
      assert.deepEqual(video_urls, [uploaded])
      assert.equal(omni_reference_task_type, 'reference')
      return Response.json({ code: 200, data: [{ status: 'submitted', task_id: 'task_kling' }] })
    }
    if (url === '/provider/apimart/v1/tasks/task_kling') return Response.json({ data: { status: 'completed', result: { videos: [{ url: [resultUrl] }] } } })
    if (url === `/apiyi/media?url=${encodeURIComponent(resultUrl)}`) return new Response('ready video', { headers: { 'Content-Type': 'video/mp4' } })
    throw new Error(`Unexpected URL ${url}`)
  })
  const rules = api.videoReferenceRules(settings.baseUrl, settings.model)
  assert.equal(rules.frames, false)
  assert.equal(rules.totals.maxVideoSeconds, 20)
  assert.equal(rules.media({ kind: 'video', url: local }).maxMB, 50)
  assert.equal(rules.media({ kind: 'video', url: uploaded }).maxMB, undefined)
  const result = await api.generateRemoteVideo(settings, { prompt: 'test', seconds: 5, size: '16:9', mode: 'all_reference', referenceVideos: [local] })
  assert.equal(await result.blob.text(), 'ready video')
})


test('text defaults recognize Claude and prefer the current mainstream GPT over catalog order', () => {
  assert.equal(api.isModelAutoEnabled({ id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', capability: 'text' }), true)
  const available = ['deepseek-chat', 'gpt-4o', 'gpt-6.2-sol', 'gpt-6.2-mini', 'claude-sonnet-5-5'].map(id => ({ id, name: id, capability: 'text', enabled: true }))
  assert.equal(api.pickPreferredModelId(available, 'text'), 'gpt-6.2-sol')
  assert.notEqual(api.pickPreferredModelId(available.map(model => ({ ...model, enabled: model.id !== 'gpt-6.2-sol' })), 'text'), 'gpt-6.2-sol')
})

test('HFSY preserves the completed task URL before download and never resubmits generation', async (t) => {
  const events = []
  t.mock.method(globalThis, 'fetch', async (_url, init = {}) => {
    assert.notEqual(init.method, 'POST')
    events.push('download')
    return new Response('video', { headers: { 'Content-Type': 'video/mp4' } })
  })
  const result = await api.resumeHfsyVideoTask({ baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test', model: 'sd-2-fast-480' }, 'existing-task', {
    onResultUrl: (url, id) => events.push(['url', url, id]),
    onProgress: (_, status) => events.push(status),
  }, { status: 'SUCCESS', result_url: 'https://example.test/result.mp4' })
  assert.equal(result.taskId, 'existing-task')
  assert.deepEqual(events, [['url','https://example.test/result.mp4','existing-task'], 'downloading', 'download', 'completed'])
})
test('video download moves past a stuck body instead of staying at 100 percent forever', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    if (calls === 1) return { ok: true, status: 200, headers: new Headers({ 'Content-Type': 'video/mp4' }), blob: () => new Promise(() => {}) }
    return new Response('complete-video', { headers: { 'Content-Type': 'video/mp4' } })
  })
  const blob = await api.downloadGeneratedVideoBlob('https://example.test/result.mp4', { attemptTimeoutMs: 10 })
  assert.equal(await blob.text(), 'complete-video')
  assert.equal(calls, 2)
})

test('generated-image download unwraps old relay links and falls back to the exact direct signed URL', async t => {
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  const source='https://file.hfsyapi.cn/result.png?signature=keep-this-value',calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push(String(url));assert.equal(init.cache,'no-store')
    if(String(url).startsWith('/apiyi/media'))return new Response('relay unavailable',{status:502})
    assert.equal(String(url),source)
    return new Response(new Blob(['generated-image-bytes'],{type:'image/png'}))
  })
  const blob=await api.downloadGeneratedImageBlob(`/apiyi/media?url=${encodeURIComponent(source)}`,{attemptTimeoutMs:50})
  assert.equal(await blob.text(),'generated-image-bytes')
  assert.deepEqual(calls,[`/apiyi/media?url=${encodeURIComponent(source)}`,source])
})

test('generated-image download escapes an unresponsive body without waiting forever',async t=>{
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{
    calls++
    if(calls===1)return {ok:true,status:200,blob:()=>new Promise(()=>{})}
    return new Response(new Blob(['complete-image'],{type:'image/png'}))
  })
  const image=await api.downloadGeneratedImageBlob('https://file.hfsyapi.cn/completed.png',{attemptTimeoutMs:10})
  assert.equal(await image.text(),'complete-image');assert.equal(calls,2)
})

test('image recovery refreshes a completed task before reusing an expired image URL and never creates another task',async t=>{
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  const fresh='https://file.hfsyapi.cn/completed.png?signature=fresh',expired='https://file.hfsyapi.cn/completed.png?signature=expired',calls=[],saved=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const path=String(url);calls.push(path)
    assert.notEqual(init?.method,'POST')
    if(path.includes('/image/query/'))return Response.json({status:'completed',images:[{url:fresh}]})
    assert.equal(path,`/apiyi/media?url=${encodeURIComponent(fresh)}`)
    assert.equal(saved.length,1)
    return new Response(new Blob(['recovered-image'],{type:'image/png'}))
  })
  const result=await api.readRecoverableImage({settings:{baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-key',model:'gpt-image-2'},taskId:'task_already_paid',sourceUrl:expired,preferTask:true,onResultUrl:url=>{saved.push(url)}})
  assert.equal(await result.blob.text(),'recovered-image')
  assert.equal(result.taskId,'task_already_paid')
  assert.equal(calls.some(url=>url.includes('signature%3Dexpired')||url.includes('signature=expired')),false)
})

test('image recovery retains the original result when a refreshed task returns an unusable CDN URL', async t => {
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  const original='https://file.hfsyapi.cn/original.png?signature=original'
  const stale='https://file.hfsyapi.cn/stale.png?signature=stale'
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const path=String(url);calls.push(path);assert.notEqual(init?.method,'POST')
    if(path.includes('/image/query/'))return Response.json({status:'completed',images:[{url:stale}]})
    if(path.includes('stale.png'))return new Response('unavailable',{status:503})
    assert.equal(path,`/apiyi/media?url=${encodeURIComponent(original)}`)
    return new Response(new Blob(['original-image'],{type:'image/png'}))
  })
  const result=await api.readRecoverableImage({settings:{baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-key',model:'gpt-image-2'},taskId:'already-paid',sourceUrl:original,preferTask:true})
  assert.equal(result.sourceUrl,original)
  assert.equal(await result.blob.text(),'original-image')
  assert.equal(calls.filter(url=>url.includes('/image/query/')).length,1)
})

test('manual recovery downloads the saved receipt when refreshing the task query hangs', async t => {
  browserGlobal(t,'window',{setTimeout(callback){return setTimeout(callback,0)},clearTimeout,location:{href:'http://localhost/'}})
  let querySignal
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push(String(url));assert.notEqual(init?.method,'POST')
    if(String(url).includes('/image/query/')) {querySignal=init.signal;return new Promise(()=>{})}
    return new Response(new Blob(['saved-original'],{type:'image/png'}))
  })
  const result=await api.readRecoverableImage({settings:{baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-key',model:'gpt-image-2'},taskId:'already-paid',sourceUrl:'https://file.hfsyapi.cn/original.png',preferTask:true,attemptTimeoutMs:10})
  assert.equal(await result.blob.text(),'saved-original')
  assert.equal(querySignal.aborted,true)
  assert.equal(calls.length,2)
})

test('fresh image results download immediately without querying the task again', async t => {
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  let calls=0
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls++;assert.notEqual(init?.method,'POST');assert.equal(String(url).includes('/image/query/'),false)
    return new Response(new Blob(['fresh-image'],{type:'image/png'}))
  })
  const result=await api.readRecoverableImage({settings:{baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-key',model:'gpt-image-2'},taskId:'already-paid',sourceUrl:'https://file.hfsyapi.cn/fresh.png'})
  assert.equal(await result.blob.text(),'fresh-image');assert.equal(calls,1)
})

test('generated-image fallback does not forward provider credentials to a direct CDN request',async t=>{
  browserGlobal(t,'window',{setTimeout,clearTimeout,location:{href:'http://localhost/'}})
  const source='https://www.qixinai.net/result.png',headers=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const current=new Headers(init?.headers);headers.push(current)
    if(String(url).startsWith('/apiyi/media'))return new Response('unavailable',{status:502})
    assert.equal(String(url),source);assert.equal(current.has('authorization'),false);assert.equal(current.has('x-disylab-media-authorization'),false)
    return new Response(new Blob(['image'],{type:'image/png'}))
  })
  await api.downloadGeneratedImageBlob(source,{authorization:'Bearer private-key'})
  assert.equal(headers[0].get('x-disylab-media-authorization'),'Bearer private-key')
  assert.equal(headers.at(-1).has('x-disylab-media-authorization'),false)
})
test('deadline covers hung response headers and respects explicit cancellation', async () => {
  const { withProviderDeadline } = await import(transport)
  let requestSignal
  await assert.rejects(withProviderDeadline(async signal => { requestSignal = signal; return new Promise(() => {}) }, undefined, 10), { name: 'TimeoutError' })
  assert.equal(requestSignal.aborted, true)
  const controller = new AbortController()
  const pending = withProviderDeadline(async () => new Promise(() => {}), controller.signal, 1000)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test('HFSY video jobs can finish hours later without another generation request', async (t) => {
  browserGlobal(t, 'window', { setTimeout(callback) { callback(); return 1 }, clearTimeout() {} })
  let clock = Date.now(), queries = 0
  t.mock.method(Date, 'now', () => clock)
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    assert.notEqual(init.method, 'POST')
    if (String(url).includes('/video/query')) {
      queries++
      clock += 2 * 60 * 60_000
      return Response.json(queries === 1 ? { status: 'PROCESSING' } : { status: 'SUCCESS', result_url: 'https://example.test/late.mp4' })
    }
    return new Response('late video', { headers: { 'Content-Type': 'video/mp4' } })
  })
  const result = await api.resumeHfsyVideoTask({ baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test', model: 'sd-2-mini-720' }, 'late-video')
  assert.equal(queries, 2)
  assert.equal(await result.blob.text(), 'late video')
})

test('HFSY image jobs keep polling after hours and preserve explicit cancellation', async (t) => {
  browserGlobal(t, 'window', { setTimeout(callback) { callback(); return 1 }, clearTimeout() {} })
  let clock = Date.now(), queries = 0
  t.mock.method(Date, 'now', () => clock)
  t.mock.method(globalThis, 'fetch', async (_url, init = {}) => {
    if (init.method === 'POST') return Response.json({ id: 'late-image', status: 'queued' })
    queries++; clock += 2 * 60 * 60_000
    return Response.json(queries === 1 ? { status: 'processing' } : { status: 'completed', images: [{ url: 'https://example.test/late.png' }] })
  })
  const settings = { baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test', model: 'gpt-image-2' }
  assert.equal((await api.generateRemoteImages(settings, { prompt: 'draw', count: 1 })).length, 1)
  assert.equal(queries, 2)
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async () => { controller.abort(); return Response.json({ status: 'PROCESSING' }) })
  await assert.rejects(api.resumeHfsyVideoTask({ ...settings, model: 'sd-2-mini-720' }, 'cancel-task', { signal: controller.signal }), { name: 'AbortError' })
})

test('recovering an accepted image task only queries the original task and never POSTs generation', async (t) => {
  browserGlobal(t, 'window', { setTimeout(callback) { callback(); return 1 }, clearTimeout() {} })
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    requests.push(String(url)); assert.notEqual(init.method, 'POST')
    return Response.json({ status: 'completed', images: [{ url: 'https://example.test/recovered.png' }] })
  })
  for (const baseUrl of ['https://provider.test/v1', 'https://www.hfsyapi.cn/v1', 'https://grsaiapi.com']) {
    const result = await api.recoverGeneratedImageTask({ baseUrl, model: 'gpt-image-2', apiKey: 'test' }, 'original-task')
    assert.equal(result[0].url, 'https://example.test/recovered.png')
  }
  assert.equal(requests.length, 3)
  for (const url of requests) assert.ok(url.includes('original-task'))
  await assert.rejects(api.recoverGeneratedImageTask({ baseUrl: 'https://provider.test/v1', model: 'image', apiKey: 'test' }, '../bad'), /编号无效/)
  const controller = new AbortController(); controller.abort()
  await assert.rejects(api.recoverGeneratedImageTask({ baseUrl: 'https://provider.test/v1', model: 'image', apiKey: 'test' }, 'task', controller.signal), { name: 'AbortError' })
})

test('HFSY task failures retain nested vendor codes and redact credentials in details', async () => {
  const failure = { status: 'FAILED', fail_reason: '暂时无法生成', data: { error: { message: 'insufficient_balance', code: 'BALANCE_NOT_ENOUGH' } }, api_key: 'private-test-key' }
  await assert.rejects(api.resumeHfsyVideoTask({ baseUrl: 'https://www.hfsyapi.cn/v1', apiKey: 'test', model: 'sd-2-mini-720' }, 'failed-task', {}, failure), error => {
    assert.equal(error.requestId, 'failed-task')
    assert.match(error.detail, /暂时无法生成/)
    assert.match(error.detail, /BALANCE_NOT_ENOUGH/)
    assert.doesNotMatch(error.detail, /private-test-key/)
    return true
  })
})

test('HappyWan variants retain their documented asset counts, duration, image aggregate and audio support',()=>{
 const base='https://www.hfsyapi.cn/v1'
 for(const model of ['happywan-480','happywan-720','happywan-1080']){
  const limits=api.hfsyVideoLimits(model),rules=api.videoReferenceRules(base,model)
  assert.equal(limits.minSeconds,4);assert.equal(limits.maxSeconds,45);assert.equal(limits.images,50);assert.equal(limits.audios,10);assert.equal(limits.videos,10);assert.equal(limits.maxAssets,50)
  assert.equal(limits.ratios.includes('21:9'),false);assert.equal(rules.totals.maxVideoSeconds,15);assert.equal(rules.totals.maxImageBytes,undefined)
  const clip=rules.media({kind:'video',url:'https://fixture/video.mp4',publicUrl:'https://fixture/video.mp4'});assert.deepEqual(clip.seconds,[3,10]);assert.equal(clip.maxMB,200)
 }
 const capabilities=api.getHfsyImageCapabilities(base,'seedream-5.5');assert.deepEqual(capabilities.resolutions,['1K','2K'])
 assert.equal(api.getHfsyImageCapabilities(base,'gpt-image-2.6-flare').images,9)
 assert.equal(api.getHfsyImageCapabilities(base,'gpt-image-2.5-sunburst').images,10)
})

test('HappyWan fixed NV validates before billing and preserves the official result URL',async t=>{
 browserGlobal(t,'window',{setTimeout:(callback,delay)=>setTimeout(callback,delay<10000?0:delay),clearTimeout})
 const calls=[];t.mock.method(globalThis,'fetch',async(url,init={})=>{calls.push({url:String(url),body:init.body&&JSON.parse(init.body)});if(init.method==='POST')return Response.json({id:'nv-task',status:'IN_PROGRESS'});if(String(url).includes('video/query'))return Response.json({success:true,data:{id:'nv-task',status:'completed',result_url:'https://official.example.test/output.mp4'}});return new Response('video',{headers:{'Content-Type':'video/mp4'}})})
 for(const model of ['happywan-480-fixed-nv','happywan-720-fixed-nv','happywan-1080-fixed-nv']){
  const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model},base={prompt:'配合参考音乐连续运动',seconds:45,size:'16:9',aspectRatio:'16:9',mode:'all_reference',referenceAudios:['https://fixture/voice.wav']}
  const limits=api.hfsyVideoLimits(model),rules=api.videoReferenceRules(settings.baseUrl,model)
  assert.deepEqual([limits.images,limits.videos,limits.audios,limits.maxAssets,limits.maxSeconds],[50,0,10,50,45]);assert.equal(rules.frames,false)
  assert.deepEqual(rules.media({kind:'image',publicUrl:'https://fixture/image.png'}),{types:['image/jpeg','image/png','image/webp','image/bmp'],maxMB:20,minSide:400})
  assert.equal(rules.totals.maxImageBytes,undefined)
  calls.length=0
  for(const patch of [{seconds:46},{referenceVideos:['https://fixture/ref.mp4']},{referenceAudios:Array.from({length:11},(_,i)=>'https://fixture/'+i+'.wav')},{referenceImages:Array.from({length:50},(_,i)=>'https://fixture/'+i+'.png')},{aspectRatio:'21:9'}])await assert.rejects(api.generateRemoteVideo(settings,{...base,...patch}),error=>error.category==='platform')
  assert.equal(calls.length,0)
  const result=await api.generateRemoteVideo(settings,base)
  assert.equal(result.sourceUrl,'https://official.example.test/output.mp4');assert.equal(result.taskId,'nv-task')
  assert.deepEqual(calls[0].body,{model,prompt:base.prompt,duration:45,ratio:'16:9',orientation:'landscape',audios:base.referenceAudios})
 }
})

test('HFSY recovery bypasses a stale query snapshot using another GET form without creating a task',async t=>{
 browserGlobal(t,'window',{setTimeout:(callback,delay)=>setTimeout(callback,delay<10000?0:delay),clearTimeout})
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,init={})=>{
  calls.push([String(url),init.method||'GET']);assert.notEqual(init.method,'POST')
  if(String(url).includes('video/query')){assert.equal(init.cache,'no-store');return Response.json({data:{status:String(url).includes('/stale-task')?'completed':'processing',...(String(url).includes('/stale-task')?{result_url:'https://fixture/ready.mp4'}:{})}})}
  return new Response('video',{headers:{'Content-Type':'video/mp4'}})
 })
 const result=await api.resumeHfsyVideoTask({baseUrl:'https://www.hfsyapi.cn/v1',model:'happywan-720',apiKey:'mock'},'stale-task')
 assert.equal(result.sourceUrl,'https://fixture/ready.mp4');assert.equal(result.taskId,'stale-task');assert.equal(calls.filter(([url])=>url.includes('video/query')).length,11)
})

test('Muse new operations require a source video and use the documented HFSY schema',async t=>{
 const bodies=[];t.mock.method(globalThis,'fetch',async(url,init={})=>{if(init.method==='POST'){bodies.push(JSON.parse(init.body));return Response.json({id:'muse-task',status:'completed',result_url:'https://fixture/muse.mp4'})}return new Response('video',{headers:{'Content-Type':'video/mp4'}})})
 for(const model of ['muse-video-2.0-edit','muse-video-2.0-extend']){const settings={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'fake',model};const options={prompt:'接着原片继续行走',seconds:5,size:'16:9',aspectRatio:'16:9',mode:'all_reference'};await assert.rejects(api.generateRemoteVideo(settings,options));assert.equal(bodies.length,model.endsWith('extend')?1:0);await api.generateRemoteVideo(settings,{...options,referenceVideos:['https://fixture/source.mp4']});assert.deepEqual(bodies.at(-1),{model,prompt:options.prompt,duration:5,ratio:'16:9',resolution:'720p',videos:['https://fixture/source.mp4']})}
})

test('HFSY task errors expose terminal status before long inputs truncate the diagnostic',async t=>{
 t.mock.method(globalThis,'fetch',async(_url,init)=>{assert.equal(init.method,'GET');return Response.json({data:{id:'failed-existing-task',detail:{input:{prompt:'long context '.repeat(2000)}},status:'failed',fail_reason:'Muse upstream temporary error'},success:true})})
 await assert.rejects(api.resumeHfsyVideoTask({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'test-only',model:'muse-video-2.0-extend'},'failed-existing-task'),error=>{assert.match(error.detail.slice(0,2000),/Muse upstream temporary error/);assert.match(error.detail.slice(0,2000),/厂商任务状态：failed/);return true})
})

test('Muse first frame submits the real first-frame field with fixed 720p output',async t=>{
 let body;t.mock.method(globalThis,'fetch',async(url,init={})=>{if(init.method==='POST'){body=JSON.parse(init.body);return Response.json({id:'muse-first',status:'completed',result_url:'https://fixture/muse.mp4'})}return new Response('video',{headers:{'Content-Type':'video/mp4'}})})
 await api.generateRemoteVideo({baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',model:'muse-video-2.0'},{prompt:'图片中的小船前进',seconds:5,size:'16:9',aspectRatio:'16:9',mode:'image2video',firstFrame:'https://fixture/first.png'})
 assert.deepEqual(body,{model:'muse-video-2.0',prompt:'图片中的小船前进',duration:5,ratio:'16:9',resolution:'720p',start_image_url:'https://fixture/first.png'})
})
