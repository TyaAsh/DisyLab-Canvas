import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
const load=async file=>import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(fs.readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'))
const {readAssetFolderList,assetFolderName,unfileAssets,normalizeAssetTags}=await load('./assetOrganization.ts')
const {assetBriefGuide}=await load('./creationHistory.ts')
test('empty folders stay empty; legacy presets retain IDs and become ordinary editable folders',()=>{
  assert.deepEqual(readAssetFolderList([]),[])
  const legacy=[{id:'people',name:'人物',preset:true},{id:'styles',name:'风格',preset:true}]
  assert.deepEqual(readAssetFolderList(legacy),[{id:'people',name:'人物'},{id:'styles',name:'风格'}])
  assert.equal(assetFolderName('品牌参考',readAssetFolderList(legacy),'people'),'品牌参考')
  assert.deepEqual(readAssetFolderList([{id:'all',name:'bad'},{id:'x',name:' X '},{id:'x',name:'duplicate'},null]),[{id:'x',name:'X'}])
})
test('folder names prevent duplicates but permit unchanged names and reject empty labels',()=>{
  const folders=[{id:'a',name:'Brand'}]
  assert.throws(()=>assetFolderName(' brand ',folders),/同名/)
  assert.equal(assetFolderName(' Brand ',folders,'a'),'Brand')
  assert.throws(()=>assetFolderName(' ',folders),/1–40/)
  assert.throws(()=>assetFolderName('a'.repeat(41),folders),/1–40/)
})
test('removing a folder unfiles its assets without deleting media or changing other folders',()=>{
  const assets=[{id:'1',folderId:'a',mediaId:'keep',tags:['品牌']},{id:'2',folderId:'b'},{id:'3'}]
  const moved=unfileAssets(assets,'a')
  assert.equal(moved.length,3);assert.equal(moved[0].folderId,null);assert.equal(moved[0].mediaId,'keep')
  assert.deepEqual(moved[0].tags,['品牌']);assert.equal(moved[1],assets[1]);assert.equal(assets[0].folderId,'a')
})
test('tags handle Chinese commas, remove duplicates and bound stored metadata',()=>{
  assert.deepEqual(normalizeAssetTags(' 品牌，夏季,品牌\n电商 '),['品牌','夏季','电商'])
  assert.equal(normalizeAssetTags(Array.from({length:20},(_,i)=>'tag'+i)).length,12)
  assert.equal(normalizeAssetTags('x'.repeat(80))[0].length,30)
})
test('custom asset categories and purposes reach generation constraints with their original labels',()=>{
  const guide=assetBriefGuide({category:'包装刀模',purpose:'版式与结构',preserve:'品牌标志',editable:'背景'})
  assert.match(guide,/素材类型：包装刀模/);assert.match(guide,/参考用途：版式与结构/);assert.ok(!guide.includes('undefined'))
})
