import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'
const compile=async path=>ts.transpileModule(await fs.readFile(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const asModule=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64')
const catalogUrl=asModule(await compile('./modelCatalog.ts'))
const catalog=await import(catalogUrl)
const families=await import(asModule((await compile('./hfsyVideoFamilies.ts')).replace("'./modelCatalog'",JSON.stringify(catalogUrl))))
const {HFSY_VIDEO_FAMILIES,hfsyVideoVariant,hfsyVideoFamily,hfsyFamilyResolutions,resolveHfsyVideoChoice,groupVideoModelChoices,groupVideoModelOptions,manageHfsyVideoModels}=families
const base='https://www.hfsyapi.cn/v1'
const model=id=>({id,name:id,capability:'video',enabled:true,metadata:catalog.hfsyCatalogMetadata(id)})
const connection=(id='hf',baseUrl=base)=>({id,baseUrl})
const choices=(ids,conn=connection())=>ids.map(id=>({connection:conn,model:model(id)}))
const expected=[
 ['sd-2-fast-480','sd-2-fast-720'],['sd-2-vip-480','sd-2-vip-720','sd-2-vip-1080','sd-2-vip-4k'],
 ['sd-2.5-480','sd-2.5-720','sd-2.5-1080','sd-2.5-4k','sd-2.5-480-fixed','sd-2.5-480-fixed-nv'],['sd-2.5-flash-480'],
 ['sd-2.6-720-nv','sd-2.6-720','sd-2.6-1080-nv','sd-2.6-1080','sd-2.6-4k-nv','sd-2.6-4k'],
 ['sd-2.6-flash-480','sd-2.6-flash-720-nv','sd-2.6-flash-720','sd-2.6-flash-1080-nv','sd-2.6-flash-1080','sd-2.6-flash-480-fixed','sd-2.6-flash-720-fixed'],
 ['kling-4.5-480','kling-4.5-1080'],['happywan-480-nv','happywan-480','happywan-720-nv','happywan-720','happywan-1080-nv','happywan-1080'],
 ['wan-3.0-480','wan-3.0-720'],['muse-video-2.0'],['muse-video-2.0-edit'],['muse-video-2.0-extend'],['minimax-h3'],
]
test('the approved 32 real routes form ten models in the requested brand order',()=>{
 assert.deepEqual(HFSY_VIDEO_FAMILIES.map(family=>family.variants.map(variant=>variant.id)),expected)
 assert.equal(new Set(expected.flat()).size,40)
 assert.deepEqual([...new Set(HFSY_VIDEO_FAMILIES.map(family=>family.brand))],['SeeDance','Kling','HappyWan','Wan','Meta','MiniMax'])
 assert.equal(hfsyVideoVariant('sd-2.6-flash-720-fixed').variant.billing,'request')
 for(const family of HFSY_VIDEO_FAMILIES)for(const variant of family.variants){assert.equal(hfsyVideoVariant(variant.id).family,family);assert.ok(model(variant.id).metadata?.price)}
})
test('all approved variants resolve to their exact ID and retain their own price and unit',()=>{
 const all=choices(expected.flat())
 for(const family of HFSY_VIDEO_FAMILIES){const first=all.find(choice=>choice.model.id===family.variants[0].id)
  for(const variant of family.variants){const selected=resolveHfsyVideoChoice(all,first,variant.resolution,variant.scope,variant.billing)
   assert.equal(selected.model.id,variant.id);assert.deepEqual(selected.model.metadata.price,catalog.hfsyCatalogMetadata(variant.id).price)
  }
 }
 assert.equal(catalog.listedVideoCost(model('sd-2-fast-480').metadata,4).label,'约 ¥0.60')
 assert.equal(catalog.listedVideoCost(model('happywan-720-nv').metadata,10).label,'约 ¥2.20')
 assert.equal(catalog.listedVideoCost(model('happywan-720').metadata,10).label,'约 ¥3.00')
 assert.equal(catalog.listedVideoCost(model('minimax-h3').metadata,15).label,'约 ¥0.60')
})
test('missing resolution or reference scope never falls back to another scope, account or provider',()=>{
 const current=choices(['happywan-720-nv','happywan-1080'])
 const others=choices(['happywan-1080-nv'],connection('other'))
 const foreign=choices(['happywan-1080-nv'],connection('foreign','https://api.other.test/v1'))
 const all=[...current,...others,...foreign]
 assert.equal(resolveHfsyVideoChoice(all,current[0],'1080p'),undefined)
 assert.equal(resolveHfsyVideoChoice(all,current[0],'1080p','with-video')?.model.id,'happywan-1080')
 assert.deepEqual(hfsyFamilyResolutions(all,current[0]),['720p'])
 assert.equal(resolveHfsyVideoChoice(all,current[0],'4k','with-video'),undefined)
 const disabled={...current[1],model:{...current[1].model,enabled:false}}
 assert.equal(resolveHfsyVideoChoice([current[0],disabled],current[0],'1080p','with-video'),undefined)
})
test('display grouping preserves a selected real ID while ordering resolutions and brands',()=>{
 const all=choices(expected.flat().toReversed())
 const grouped=groupVideoModelChoices(all,['hf::happywan-1080'])
 assert.equal(grouped.length,13);assert.deepEqual(grouped.map(choice=>choice.family.id),HFSY_VIDEO_FAMILIES.map(family=>family.id))
 assert.equal(grouped.find(choice=>choice.family.id==='happywan').model.id,'happywan-1080')
 const happy=all.find(choice=>choice.model.id==='happywan-1080-nv')
 assert.deepEqual(hfsyFamilyResolutions(all,happy),['480p','720p','1080p'])
 const raw=all.map(choice=>({key:'hf::'+choice.model.id,name:choice.model.name,videoParameters:{baseUrl:base,modelId:choice.model.id}}))
 const displayed=groupVideoModelOptions(raw,'hf::sd-2.6-4k')
 assert.equal(displayed.length,13);assert.ok(displayed.some(option=>option.key==='hf::sd-2.6-4k'))
 assert.equal(raw.length,40)
})
test('HFSY auto-management overrides old per-route switches without appending unauthorized IDs',()=>{
 const saved=expected.flat().slice(0,4).map(id=>({...model(id),enabled:false,manuallyEnabled:false}))
 const legacy={...model('sd-2.5-480-draft'),enabled:false,manuallyEnabled:false}
 const normalized=manageHfsyVideoModels(base,[...saved,legacy])
 assert.deepEqual(normalized.map(model=>model.id),[...saved,legacy].map(model=>model.id))
 assert.ok(normalized.slice(0,4).every(model=>model.enabled&&model.manuallyEnabled===true))
 assert.equal(normalized.at(-1),legacy);assert.equal(manageHfsyVideoModels(base,normalized),normalized)
 assert.equal(manageHfsyVideoModels(base,[{...saved[0],capability:'text'}])[0].capability,'video')
})
test('non-HFSY models, switches and same-named IDs stay independent',()=>{
 const native=choices(expected.flat(),connection('native','https://api.example.test/v1'))
 assert.equal(groupVideoModelChoices(native).length,40)
 assert.equal(hfsyVideoFamily('https://hfsyapi.cn.attacker.test/v1','happywan-720'),undefined)
 assert.equal(resolveHfsyVideoChoice(native,native[0],'4k'),native[0])
 const models=native.map(choice=>({...choice.model,enabled:false,manuallyEnabled:false}))
 assert.equal(manageHfsyVideoModels('https://api.example.test/v1',models),models)
})

test('HFSY text, priced images and audio are auto-managed without adding account IDs',()=>{
 const rows=[{id:'claude-sonnet-5',name:'Claude',capability:'text',enabled:false},{id:'gpt-image-2.6',name:'GPT Image',capability:'image',enabled:false},{id:'unknown-image',name:'Unknown',capability:'image',enabled:false},{id:'seed-audio-1.5',name:'Audio',capability:'audio',enabled:false}]
 const result=manageHfsyVideoModels(base,rows)
 assert.equal(result.length,4);assert.deepEqual(result.map(m=>m.enabled),[true,true,false,true]);assert.equal(manageHfsyVideoModels(base,result),result)
 assert.equal(manageHfsyVideoModels('https://example.com/v1',rows),rows)
})
test('image and text brand groups retain each ID and isolate providers',()=>{
 const rows=choices(['mj_imagine','gpt-image-2.6','seedream-5.5-2k','claude-sonnet-5','gemini-3-pro-image-preview'])
 const native=choices(['gpt-image-2.6'],connection('other','https://example.com/v1'))[0]
 const input=[rows[0],native,...rows.slice(1)];const output=families.groupHfsyModelChoices(input)
 assert.equal(output[1],native);assert.deepEqual(new Set(output.map(v=>v.model.id)),new Set(input.map(v=>v.model.id)))
 assert.equal(families.hfsyModelBrand(base,'mj_imagine'),'Midjourney');assert.equal(families.hfsyModelBrand('https://example.com/v1','mj_imagine'),undefined)
})

test('image families merge only resolution routes and preserve same-account routing',()=>{
 for(const f of families.HFSY_IMAGE_FAMILIES){const rows=f.variants.map(v=>({connection:connection(),model:{...model(v.id),capability:'image'}}));assert.equal(families.groupHfsyImageChoices(rows).length,1);assert.equal(families.groupHfsyImageChoices(rows)[0].model.name,f.name);for(const v of f.variants)for(const r of v.resolutions){assert.equal(families.resolveHfsyImageChoice(rows,rows[0],r)?.model.id,v.id)}assert.equal(families.resolveHfsyImageChoice(rows,rows[0],'invalid'),undefined);assert.equal(families.resolveHfsyImageChoice(rows.slice(0,1),rows[0],f.variants.at(-1).resolutions[0]),undefined)}
 const native=choices(['seedream-5.5-1.5k','seedream-5.5-2k'],connection('other','https://example.com/v1'));assert.equal(families.groupHfsyImageChoices(native).length,2)
})
test('explicit HFSY utility defaults are scoped and never change other providers',()=>{const rows=[];assert.deepEqual(families.hfsyToolModels(base,rows).map(m=>m.id),['seed-audio-1.5','seed-tts-3','video-upscale']);assert.equal(families.hfsyToolModels('https://example.com/v1',rows),rows)})

test('fixed billing keeps scope and duration-independent quotes across the approved fixed routes',()=>{
 const all=choices(HFSY_VIDEO_FAMILIES.flatMap(f=>f.variants.map(v=>v.id)))
 for(const id of ['sd-2.5-480-fixed','sd-2.5-480-fixed-nv','sd-2.6-flash-480-fixed','sd-2.6-flash-720-fixed']){const selected=all.find(c=>c.model.id===id),variant=hfsyVideoVariant(id).variant;assert.equal(variant.billing,'request');assert.equal(resolveHfsyVideoChoice(all,selected,variant.resolution,variant.scope).model.id,id);assert.equal(catalog.listedVideoCost(selected.model.metadata,4).label,catalog.listedVideoCost(selected.model.metadata,30).label);assert.equal(hfsyFamilyResolutions(all,selected).includes('1080p'),false)}
})

test('HFSY image node labels show the family name while preserving the real tier ID',()=>{
 for(const family of families.HFSY_IMAGE_FAMILIES)for(const variant of family.variants)assert.equal(families.hfsyImageName(base,variant.id,variant.id),family.name)
 assert.equal(families.hfsyImageName('https://example.com/v1','seedream-5.5-1.5k','Custom Seedream 1.5K'),'Custom Seedream 1.5K')
})
