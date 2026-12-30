import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const compile=async file=>ts.transpileModule(await readFile(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const data=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const catalog=data(await compile('./modelCatalog.ts'))
const families=data((await compile('./hfsyVideoFamilies.ts')).replace("'./modelCatalog'",JSON.stringify(catalog)))
const {hfsyVideoVariant}=await import(families)
const policy=data(await compile('./textModelPolicy.ts'))
const sync=data((await compile('./providerCatalogSync.ts')).replaceAll("'./modelCatalog'",JSON.stringify(catalog)).replace("'./textModelPolicy'",JSON.stringify(policy)).replace("'./hfsyVideoFamilies'",JSON.stringify(families)))
const transport=data(await compile('./providerTransport.ts'))
const cli=data((await compile('./jimengCli.ts')).replace("'./providerTransport'",JSON.stringify(transport)))
const source=(await compile('./store.ts')).replace("'zustand'",JSON.stringify(import.meta.resolve('zustand'))).replace("'./modelCatalog'",JSON.stringify(catalog)).replace("'./providerCatalogSync'",JSON.stringify(sync)).replace("'./providerTransport'",JSON.stringify(transport)).replace("'./jimengCli'",JSON.stringify(cli)).replace("'./hfsyVideoFamilies'",JSON.stringify(families))
let instance=0
const memory=entries=>{const values=new Map(entries);return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)}}
test('private desktop seeds only managed HFSY models and persists choices without a credential',async t=>{
 const before=Object.getOwnPropertyDescriptor(globalThis,'window')
 Object.defineProperty(globalThis,'window',{configurable:true,value:{__TAURI_INTERNALS__:{}}})
 t.after(()=>before?Object.defineProperty(globalThis,'window',before):delete globalThis.window)
 const {store,local}=await setup(t,{connections:[{id:'other',baseUrl:'https://unwanted.test',apiKey:'fake-old-key',models:[]}]})
 const settings=store.getState().apiSettings
 assert.equal(settings.connections.length,1);const connection=settings.connections[0]
 assert.equal(connection.id,'desktop-hfsy');assert.equal(connection.apiKey,'desktop-managed');assert.equal(connection.baseUrl,'https://www.hfsyapi.cn/v1')
 assert.ok(connection.models.some(model=>model.id==='seedream-5.5-2k'));assert.equal(connection.models.filter(model=>model.capability==='image').length,20);assert.ok(connection.models.every(model=>model.metadata?.sourceUrl?.startsWith('https://www.hfsyapi.cn/')))
 const next={...settings,connections:[{...connection,models:connection.models.map(model=>({...model,enabled:false}))}]}
 store.getState().saveApiSettings(next)
 const saved=JSON.parse(local.getItem('disy-desktop-models'))
 assert.equal(saved.connections[0].apiKey,undefined);assert.equal(saved.connections[0].balanceToken,undefined);assert.ok(saved.connections[0].models.every(model=>model.enabled===Boolean(model.id==='video-upscale'||hfsyVideoVariant(model.id)||['text','audio','image'].includes(model.capability))))
})
async function setup(t,settings,secrets={},desktopSettings) {
  const local=memory([['disy-api-settings',JSON.stringify(settings)],...(desktopSettings ? [['disy-desktop-models',JSON.stringify(desktopSettings)]] : [])])
  const session=memory([['disy-api-secrets',JSON.stringify(secrets)],['disy-api-balance-tokens',JSON.stringify(secrets)]])
  for(const [name,value] of [['localStorage',local],['sessionStorage',session]]) {
    const before=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    t.after(()=>before?Object.defineProperty(globalThis,name,before):delete globalThis[name])
  }
  const {useDisyStore}=await import(data(source+`\n// isolated store ${instance++}`))
  return {store:useDisyStore,local,session}
}

test('old desktop catalogs recover all three Muse entries after an account refresh and retain them on restart', async t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { __TAURI_INTERNALS__: {} } })
  t.after(() => before ? Object.defineProperty(globalThis, 'window', before) : delete globalThis.window)
  const cached = { connections: [{ id: 'desktop-hfsy', modelsFetchedAt: '2026-12-23T00:00:00Z', models: [{ id: 'wan-3.0-720', name: 'Wan', capability: 'video', enabled: true }] }] }
  const { store, local } = await setup(t, {}, {}, cached)
  const initial = store.getState().apiSettings
  assert.deepEqual(initial.connections[0].models.map(model => model.id), ['wan-3.0-720'])
  const museIds = ['muse-video-2.0','muse-video-2.0-edit','muse-video-2.0-extend']
  const { mergeProviderCatalog, CATALOG_SYNC_KEY } = await import(sync)
  const { reviewedHfsyModels } = await import(catalog)
  assert.notEqual(CATALOG_SYNC_KEY, 'disylab.provider-catalog-sync.v12')
  const incoming = reviewedHfsyModels().filter(model => [...museIds, 'wan-3.0-720'].includes(model.id))
  const merged = mergeProviderCatalog(initial.connections[0].models, incoming, () => false)
  store.getState().saveApiSettings({ ...initial, connections: [{ ...initial.connections[0], models: merged, modelsFetchedAt: new Date().toISOString() }] })
  const { useDisyStore } = await import(data(source + `\n// Muse desktop restart ${instance++}`))
  const reloaded = useDisyStore.getState().apiSettings.connections[0]
  for (const id of museIds) {
    const model = reloaded.models.find(model => model.id === id)
    assert.ok(model?.enabled)
    assert.equal(model.capability, 'video')
  }
  const { groupVideoModelChoices } = await import(families)
  const choices = groupVideoModelChoices(reloaded.models.map(model => ({ connection: reloaded, model })))
  assert.deepEqual(choices.filter(choice => choice.family?.brand === 'Meta').map(choice => choice.model.name), ['Muse Video 2.0','Muse Video 2.0 · 编辑','Muse Video 2.0 · 续写'])
  assert.equal(local.getItem('disy-desktop-models').includes('desktop-managed'), false)
})
const models=[{id:'sd-2.5-720',name:'SD 2.5',capability:'video',enabled:true},{id:'MUSE_video',name:'Removed',capability:'video',enabled:true},{id:'alias',name:'Meta Muse Image',capability:'image',enabled:true}]

test('model descriptions and billing units survive save and reload without serializing arbitrary metadata',async t=>{
  const metadata={description:'固定计费视频',price:{amount:2.6,currency:'CNY',unit:'request'},sourceUrl:'https://apigo.hfsyapi.cn/pricing/model?name=sd-2.5-flash-720-fixed',apiKey:'must-not-persist'}
  const {store,local}=await setup(t,{connections:[{id:'hf',baseUrl:'https://www.hfsyapi.cn/v1',name:'HFSY',models:[{id:'sd-2.5-flash-720-fixed',name:'SD fixed',capability:'video',enabled:true,metadata}]}]},{hf:'fake'})
  assert.equal(store.getState().apiSettings.connections[0].models[0].metadata.price.unit,'request')
  store.getState().saveApiSettings(store.getState().apiSettings)
  const saved=JSON.parse(local.getItem('disy-api-settings')).connections[0].models[0].metadata
  assert.equal(saved.description,metadata.description);assert.equal(saved.price.amount,2.6)
  assert.equal(JSON.stringify(saved).includes('must-not-persist'),false)
})

test('startup removes cached retired models and provider credentials while preserving other configured models',async t=>{
  const {store,local,session}=await setup(t,{connections:[{id:'hf',baseUrl:'https://www.hfsyapi.cn/v1',name:'HFSY',models},{id:'retired',baseUrl:'https://muse.ai/',models:[]}],selectedTextModel:{connectionId:'hf',modelId:'MUSE_video'}},{hf:'fake-hf',retired:'fake-retired'})
  const settings=store.getState().apiSettings
  assert.deepEqual(settings.connections.map(x=>x.id),['hf'])
  assert.deepEqual(settings.connections[0].models.map(x=>x.id),['sd-2.5-720'])
  assert.equal(settings.connections[0].apiKey,'fake-hf')
  assert.equal(settings.selectedTextModel,undefined)
  assert.deepEqual(JSON.parse(session.getItem('disy-api-secrets')),{hf:'fake-hf'})
  assert.deepEqual(JSON.parse(session.getItem('disy-api-balance-tokens')),{hf:'fake-hf'})
  assert.deepEqual(JSON.parse(local.getItem('disy-api-settings')).connections[0].models.map(x=>x.id),['sd-2.5-720'])
})

test('saving or importing old settings cannot resurrect removed models or a retired connection',async t=>{
  const {store,local,session}=await setup(t,{connections:[]})
  store.getState().saveApiSettings({connections:[{id:'hf',baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'fake-hf',models},{id:'retired',baseUrl:'https://api.meta.ai/v1',apiKey:'fake-retired',models:[]}],selectedImageModel:{connectionId:'hf',modelId:'alias'}})
  const saved=store.getState().apiSettings
  assert.deepEqual(saved.connections.map(x=>x.id),['hf'])
  assert.deepEqual(saved.connections[0].models.map(x=>x.id),['sd-2.5-720'])
  assert.equal(saved.selectedImageModel,undefined)
  assert.equal(store.getState().apiConfigured,true)
  assert.deepEqual(JSON.parse(session.getItem('disy-api-secrets')),{hf:'fake-hf'})
  assert.equal(JSON.parse(local.getItem('disy-api-settings')).connections.length,1)
})

test('original single-connection settings also discard retired endpoints and their credential',async t=>{
  const {store,session}=await setup(t,{baseUrl:'https://muse.ai/',model:'muse-chat'})
  assert.deepEqual(store.getState().apiSettings.connections,[])
  assert.equal(session.getItem('disy-api-secret'),null)
})

test('HFSY exclusions apply on load and save without excluding another provider',async t=>{
  const ids=['Doubao-Seedance-2.0','Doubao-Seedance-2.0-fast','Doubao-Seedance-2.0-mini','Doubao-Seedance-2.5','sd-2.6-720','seedream-5.5-3k']
  const entries=ids.map(id=>({id,name:id,capability:id.startsWith('seedream')?'image':'video',enabled:true}))
  const connections=[{id:'hf',baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock',models:entries},{id:'other',baseUrl:'https://other.test/v1',apiKey:'mock',models:entries}]
  const {store}=await setup(t,{connections})
  for(const action of [()=>{},()=>store.getState().saveApiSettings({connections})]) {
    action()
    const saved=store.getState().apiSettings.connections
    assert.deepEqual(saved.find(x=>x.id==='hf').models.map(x=>x.id),ids.slice(4))
    assert.deepEqual(saved.find(x=>x.id==='other').models.map(x=>x.id),ids)
  }
})

test('managed HFSY video switches survive save/reload while other providers and missing routes stay untouched',async t=>{
 const entries=['sd-2-fast-480','kling-4.5-1080','minimax-h3'].map(id=>({id,name:id,capability:'video',enabled:false,manuallyEnabled:false}))
 const connections=[{id:'hf',name:'HFSY',baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'fixture-key',models:entries},{id:'native',name:'Other',baseUrl:'https://api.other.test/v1',apiKey:'other-key',models:entries}]
 const {store,local,session}=await setup(t,{connections},{hf:'fixture-key',native:'other-key'})
 const assertSettings=settings=>{
  const hf=settings.connections.find(connection=>connection.id==='hf'),native=settings.connections.find(connection=>connection.id==='native')
  assert.equal(hf.models.length,3);assert.ok(hf.models.every(model=>model.enabled&&model.manuallyEnabled===true))
  assert.ok(native.models.every(model=>!model.enabled&&model.manuallyEnabled===false))
  assert.equal(hf.models.some(model=>model.id==='sd-2-fast-720'),false)
 }
 assertSettings(store.getState().apiSettings)
 store.getState().saveApiSettings({connections})
 assertSettings(store.getState().apiSettings)
 const {useDisyStore}=await import(data(source+`\n// managed reload ${instance++}`))
 assertSettings(useDisyStore.getState().apiSettings)
 assert.equal(local.getItem('disy-api-settings').includes('fixture-key'),false)
 assert.ok(session.getItem('disy-api-secrets').includes('fixture-key'))
})
