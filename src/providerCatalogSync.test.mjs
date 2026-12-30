import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
const compile = async file => ts.transpileModule(await readFile(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const data = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const policy = data(await compile('./textModelPolicy.ts'))
const catalogSource = data(await compile('./modelCatalog.ts'))
const catalog = await import(catalogSource)
const families=data((await compile('./hfsyVideoFamilies.ts')).replace("'./modelCatalog'",JSON.stringify(catalogSource)))
const sync = await import(data((await compile('./providerCatalogSync.ts')).replace("'./textModelPolicy'", JSON.stringify(policy)).replaceAll("'./modelCatalog'", JSON.stringify(catalogSource)).replace("'./hfsyVideoFamilies'",JSON.stringify(families))))
const model = (id, enabled = false, manuallyEnabled) => ({ id, name: id, enabled, manuallyEnabled, capability: 'text' })

test('the complete regional snapshot lists twenty priced images and no unpriced image/video choices',()=>{
 const images=catalog.reviewedHfsyModels().filter(x=>x.capability==='image')
 assert.equal(images.length,20)
 assert.ok(catalog.reviewedHfsyModels().filter(x=>['image','video'].includes(x.capability)).every(x=>x.metadata?.price))
 for(const id of ['seedream-5.5','seedream-5.0-pro','mj_blend']) assert.equal(images.some(x=>x.id===id),false)
 assert.equal(catalog.hfsyCatalogMetadata('gpt-image-2.6').price.amount,.02)
 assert.equal(catalog.hfsyCatalogMetadata('nano-banana-3-8k').price.amount,.18)
 assert.equal(catalog.listedImageCost(catalog.hfsyCatalogMetadata('seedream-5.5-2k'),3).label,'约 ¥0.60')
 assert.equal(catalog.listedImageCost(catalog.hfsyCatalogMetadata('gpt-image-2.6'),4).label,'约 ¥0.08')
 assert.equal(catalog.listedVideoCost(catalog.hfsyCatalogMetadata('sd-2.6-720'),10,2).label,'约 ¥7.00')
 assert.equal(catalog.listedVideoCost(catalog.hfsyCatalogMetadata('sd-2.6-flash-720-fixed'),30,2).label,'约 ¥5.20')
 assert.equal(catalog.listedImageCost(undefined,1),null)
 assert.equal(catalog.listedImageCost(catalog.hfsyCatalogMetadata('seedream-5.5-2k'),0),null)
 const old={id:'gpt-image-2.6',name:'GPT Image',enabled:true,capability:'image',metadata:{description:'old description without pricing'}}
 assert.equal(sync.pruneHfsyCachedModels({baseUrl:'https://www.hfsyapi.cn/v1',models:[old]}).length,1)
})

test('reviewed catalog exposes all thirteen SD 2.6 variants and the three image tiers',()=>{
 const rows=catalog.reviewedHfsyModels()
 assert.equal(rows.filter(x=>x.id.startsWith('sd-2.6-')).length,13)
 for(const id of ['seedream-5.5-1.5k','seedream-5.5-2k','seedream-5.5-3k']) assert.equal(rows.find(x=>x.id===id).capability,'image')
 assert.equal(rows.some(x=>catalog.isExcludedHfsyModel(x.id)),false)
  const cached=['Doubao-Seedance-2.0','Doubao-Seedance-2.0-fast','Doubao-Seedance-2.0-mini','Doubao-Seedance-2.5','sd-2.6-720','seedream-5.5-3k'].map(id=>({...model(id),capability:'video'}))
 assert.deepEqual(sync.pruneHfsyCachedModels({baseUrl:'https://www.hfsyapi.cn/v1',models:cached}).map(x=>x.id),['sd-2.6-720','seedream-5.5-3k'])
})
test('existing unchecked lists acquire mainstream defaults exactly as new catalogs do', () => {
  const models = sync.recommendCatalogModels([model('gpt-4o'),model('gpt-6.2-sol'),model('claude-sonnet-5-5'),model('deepseek-chat')])
  assert.deepEqual(models.filter(item => item.enabled).map(item => item.id), ['gpt-6.2-sol','claude-sonnet-5-5','deepseek-chat'])
})
test('explicit user disabling and enabling survives subsequent refreshes', () => {
  const before = [model('claude-sonnet-5-5',false,false),model('gpt-4o',true,true)]
  const after = sync.mergeProviderCatalog(before, [...before,model('deepseek-chat')], () => false)
  assert.equal(after[0].enabled,false); assert.equal(after[1].enabled,true); assert.equal(after[2].enabled,true)
})

test('complete catalogs apply the requested media defaults without keeping old automatic selections', () => {
  const imageIds=['gpt-image-2','gpt-image-2.6','gpt-image-2.6-flare','gpt-image-2.6-sunburst','nano-banana-2','nano-banana-2.1','nano-banana-pro','seedream-5.5-3k']
  const otherImageIds=['gpt-image-2.5','gpt-image-2.5-flare','gpt-image-2pro','flux-pro','gemini-3-pro-image-preview']
  const videoIds=['sd-2-fast-480','sd-2.5-flash-720-fixed','wan-3.0-720','wan2.7-r2v','happywan-720','happywan-480-fixed-nv','happywan-720-fixed-nv','happywan-1080-fixed-nv','video-upscale']
  const otherVideoIds=['minimax-h3','Doubao-Seedance-2.5','seedance-2.0','veo-3.1','gemini-omni-1.2-flash']
  const incoming=[...imageIds,...otherImageIds].map(id=>({...model(id,true),capability:'image'})).concat([...videoIds,...otherVideoIds].map(id=>({...model(id,true),capability:'video'})))
  const result=sync.recommendCatalogModels(incoming)
  assert.equal(result.length,incoming.length)
  assert.deepEqual(result.filter(x=>x.enabled).map(x=>x.id),[...imageIds,...videoIds])
  const manual=sync.recommendCatalogModels(incoming.map(x=>({...x,manuallyEnabled:x.id==='flux-pro'?true:x.id==='minimax-h3'?false:undefined})))
  assert.equal(manual.find(x=>x.id==='flux-pro').enabled,true)
  assert.equal(manual.find(x=>x.id==='minimax-h3').enabled,false)
})

test('catalog refresh retains description metadata if the public pricing service is unavailable', () => {
  const previous=[{...model('sd-2.5-flash-720-fixed',true),capability:'video',metadata:{description:'视频创作',price:{amount:2.6,currency:'CNY',unit:'request'}}}]
  const next=sync.mergeProviderCatalog(previous,[{id:previous[0].id,name:previous[0].name,capability:'video'}],()=>false)
  assert.deepEqual(next[0].metadata,previous[0].metadata)
})

test('HFSY marketplace metadata retains billing units and numeric model constraints', () => {
  const result=catalog.parseHfsyMarketplaceCatalog({success:true,data:[{model_name:'sd-2.5-flash-720-fixed',description:'Flash 视频创作',tags:'视频',enable_groups:['default'],supported_endpoint_types:['openai'],quota_type:1,model_price:2.6,price_per_second_display:false,constraints:JSON.stringify({image_upload_limit:10,video_upload_limit:5,audio_upload_limit:5,prompt_max_length:10000,video_duration_options:[4,5,30],aspect_ratio_options:['9:16','16:9']})},{model_name:'minimax-h3',description:'图像驱动视频',tags:'视频',enable_groups:['default'],supported_endpoint_types:['openai'],quota_type:1,model_price:0.2,price_per_second_display:true,constraints:'null'}]})
  const fixed=result.find(x=>x.id==='sd-2.5-flash-720-fixed')
  assert.deepEqual(fixed.metadata.price,{amount:2.6,currency:'CNY',unit:'request'})
  assert.equal(fixed.metadata.limits.images,10);assert.equal(fixed.metadata.limits.videos,5)
  assert.deepEqual(fixed.metadata.limits.durations,[4,5,30])
  assert.equal(result.find(x=>x.id==='minimax-h3').metadata.price.unit,'second')
  assert.equal(catalog.readModelMetadata({description:'  model description  ',apiKey:'not-stored',price:{amount:-1,currency:'CNY',unit:'request'}}).description,'model description')
  assert.equal(JSON.stringify(catalog.readModelMetadata({description:'info',apiKey:'secret'})).includes('secret'),false)
})
test('new catalogs remove retired models rather than retaining stale entries', () => {
  assert.deepEqual(sync.mergeProviderCatalog([model('gpt-4o',true)],[model('gpt-6.2-sol')],()=>false).map(item=>item.id), ['gpt-6.2-sol'])
  assert.throws(()=>sync.mergeProviderCatalog([model('gpt-4o',true)],[],()=>false), /空目录/)
  assert.deepEqual(sync.mergeProviderCatalog([model('sd-2.5-flash-720',true)],[],()=>false,{allowEmpty:true}),[])
})

test('HFSY caches retain documented images while pruning undocumented price-page omissions',()=>{
 const connection={baseUrl:'https://www.hfsyapi.cn/v1',modelsFetchedAt:'2026-12-08T00:00:00Z',models:[{...model('sd-2.5-flash-720',true),capability:'video'},{...model('gpt-image-2.6-flare',true),capability:'image'},{...model('sd-2.5-480-fixed',true),capability:'video'}]}
 assert.deepEqual(sync.pruneHfsyCachedModels(connection).map(m=>m.id),['gpt-image-2.6-flare','sd-2.5-480-fixed'])
 const current={...connection,modelsFetchedAt:'2026-12-18T00:00:00Z'}
 assert.deepEqual(sync.pruneHfsyCachedModels(current).map(m=>m.id),['gpt-image-2.6-flare','sd-2.5-480-fixed'])
 assert.equal(sync.pruneHfsyCachedModels({...connection,baseUrl:'https://api.openai.com/v1'}),connection.models)
})

test('HFSY final stays available for manual selection without becoming an automatic video default', () => {
  const rows=sync.recommendCatalogModels(['sd-2.5-480-draft','sd-2.5-1080-final'].map(id=>({id,name:id,capability:'video',enabled:false})))
  assert.equal(rows.find(x=>x.id==='sd-2.5-480-draft').enabled,true)
  assert.equal(rows.find(x=>x.id==='sd-2.5-1080-final').enabled,false)
  assert.equal(sync.recommendCatalogModels([{...rows[1],manuallyEnabled:true}])[0].enabled,true)
  assert.equal(catalog.hfsyCatalogMetadata('sd-2.5-480-fixed').price.unit,'request')
  assert.equal(catalog.hfsyCatalogMetadata('sd-2.5-480-draft').price.unit,'second')
  assert.equal(catalog.hfsyCatalogMetadata('sd-2.5-flash-720'),undefined)
})

test('HFSY global pricing does not lose audio models or untagged NV variants', () => {
 const base={enable_groups:['default'],supported_endpoint_types:['openai']}
 const result=catalog.parseHfsyMarketplaceCatalog({success:true,data:[{...base,model_name:'sd-2.5-1080-nv'},{...base,model_name:'seed-audio-1.5',tags:'音频'},{...base,model_name:'Doubao-Seedance-2.5',tags:'视频',constraints:{video_resolution_options:['480p','1080p'],video_upload_limit:10}},{...base,model_name:'old-model',tags:'视频',retired:true}]})
 assert.equal(result.find(m=>m.id==='sd-2.5-1080-nv').capability,'video')
 assert.equal(result.find(m=>m.id==='seed-audio-1.5').capability,'audio')
 assert.equal(result.some(m=>m.id==='Doubao-Seedance-2.5'),false)
 assert.equal(result.some(m=>m.id==='old-model'),false)
})
test('randomized sync deadlines stay within 48–72 hours', () => {
  assert.equal(sync.nextCatalogCheck(0,0),48*3600000)
  assert.equal(sync.nextCatalogCheck(0,1),72*3600000)
  assert.equal(sync.nextCatalogCheck(0,.5),60*3600000)
})
test('Muse API and account providers are retired without removing HFSY', () => {
  for (const baseUrl of ['https://api.meta.ai/v1','https://muse.ai/','https://www.muse.ai/']) assert.equal(sync.isRetiredProvider({baseUrl}),true)
  assert.equal(sync.isRetiredProvider({baseUrl:'https://www.hfsyapi.cn/v1'}),false)
})

test('all catalog parsers exclude removed families by ID and display name without losing other vendors', () => {
  const rows=[{id:'muse-video'},{id:'MUSE_IMAGE'},{id:'vendor/model',name:'Meta Muse Spark'},{id:'wan-3.0-720'},{id:'Doubao-Seedance-2.0'}]
  assert.deepEqual(catalog.parseRemoteModelCatalog({data:{models:rows}}).map(x=>x.id).sort(),['Doubao-Seedance-2.0','wan-3.0-720'].sort())
  assert.deepEqual(catalog.parseRemoteModelCatalog(['muse_video','MUSE-chat','sd-2.5-720']).map(x=>x.id),['sd-2.5-720'])
  const marketplace=rows.map(({id,...rest})=>({model_name:id,...rest,tags:['视频'],enable_groups:['default'],supported_endpoint_types:['video']}))
  assert.deepEqual(catalog.parseHfsyMarketplaceCatalog({success:true,data:marketplace}).map(x=>x.id),['wan-3.0-720'])
})

test('removed enabled models cannot return through recommendations or catalog refreshes', () => {
  const previous=[{...model('muse-video',true,true),capability:'video'},model('gpt-6.2-sol',true)]
  assert.deepEqual(sync.recommendCatalogModels(previous).map(x=>x.id),['gpt-6.2-sol'])
  const incoming=[...previous,{...model('gateway-alias'),name:'MUSE Image'}]
  assert.deepEqual(sync.mergeProviderCatalog(previous,incoming,()=>true).map(x=>x.id),['gpt-6.2-sol'])
  assert.deepEqual(sync.mergeProviderCatalog(previous,[previous[0]],()=>true),[])
})

test('an audio model keeps its user-selected API protocol after a catalog refresh',()=>{
 const previous=[{id:'custom-audio',name:'自有音频',capability:'audio',enabled:true,manuallyEnabled:true,audioProtocol:'task'}]
 const next=sync.mergeProviderCatalog(previous,[{id:'custom-audio',name:'音频模型',capability:'audio'}],()=>true)
 assert.equal(next[0].audioProtocol,'task');assert.equal(next[0].enabled,true)
})
test('HFSY cached text families survive pruning without overriding manual choices', () => {
  const models=[model('gpt-6.2-sol',true,true),model('claude-sonnet-5-5',false,false),model('gemini-4-neon',true),model('glm-5.3-flash',false)]
  const kept=sync.pruneHfsyCachedModels({baseUrl:'https://www.hfsyapi.cn/v1',models})
  assert.deepEqual(kept.map(m=>m.id),models.map(m=>m.id))
  assert.equal(kept.find(m=>m.id==='claude-sonnet-5-5').enabled,false)
  const refreshed=sync.mergeProviderCatalog(kept,models,()=>false)
  assert.equal(refreshed.find(m=>m.id==='claude-sonnet-5-5').enabled,false)
  assert.equal(refreshed.find(m=>m.id==='gpt-6.2-sol').enabled,true)
  assert.equal(refreshed.find(m=>m.id==='gemini-4-neon').enabled,true)
})

test('fixed HappyWan prices charge per output, never multiply by video duration',()=>{
 for(const [id,amount]of [['happywan-480-fixed-nv',3.9],['happywan-720-fixed-nv',8.9],['happywan-1080-fixed-nv',16.6]]){
  const metadata=catalog.hfsyCatalogMetadata(id)
  assert.equal(metadata.price.unit,'request');assert.equal(metadata.price.amount,amount)
  assert.equal(catalog.listedVideoCost(metadata,4).label,catalog.listedVideoCost(metadata,45).label)
  assert.equal(catalog.listedVideoCost(metadata,45,2).label,'约 ¥'+(amount*2).toFixed(2))
  const parsed=catalog.parseHfsyMarketplaceCatalog({success:true,data:[{model_name:id,tags:'视频',enable_groups:['default'],supported_endpoint_types:['openai'],quota_type:1,model_price:amount,price_per_second_display:false}]})
  assert.deepEqual(parsed[0].metadata.price,metadata.price)
 }
 assert.equal(catalog.listedVideoCost({price:{amount:.3,currency:'CNY',unit:'second'}},10).label,'约 ¥3.00')
})
