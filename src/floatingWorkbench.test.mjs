import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
const compiled=ts.transpileModule(await readFile(new URL('./floatingWorkbench.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {defaultWorkbenchRect,clampWorkbenchRect,moveWorkbenchRect,resizeWorkbenchRect}=await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const inside=(rect,viewport)=>{assert.ok(rect.x>=12&&rect.y>=12);assert.ok(rect.width>0&&rect.height>0);assert.ok(rect.x+rect.width<=viewport.width-12+.001);assert.ok(rect.y+rect.height<=viewport.height-12+.001)}
test('default and restored windows remain reachable across desktop and phone viewports',()=>{
 for(const viewport of [{width:1920,height:1080},{width:1280,height:720},{width:390,height:844},{width:320,height:568}]){
  inside(defaultWorkbenchRect(viewport),viewport)
  inside(clampWorkbenchRect({x:5000,y:-200,width:1800,height:1800},viewport),viewport)
  inside(clampWorkbenchRect({x:NaN,y:Infinity,width:-10,height:0},viewport),viewport)
 }
})
test('dragging clamps to the visible viewport without changing window size',()=>{
 const viewport={width:1280,height:900},rect={x:300,y:180,width:520,height:600}
 for(const [dx,dy]of [[-2000,-2000],[2000,2000],[-90,25]]){const next=moveWorkbenchRect(rect,dx,dy,viewport);inside(next,viewport);assert.equal(next.width,rect.width);assert.equal(next.height,rect.height)}
})
test('all eight resize directions keep the opposite edges fixed and respect bounds',()=>{
 const viewport={width:1600,height:1000},rect={x:500,y:200,width:520,height:600}
 for(const edge of ['n','ne','e','se','s','sw','w','nw'])for(const delta of [-2000,-100,100,2000]){
  const next=resizeWorkbenchRect(rect,edge,delta,delta,viewport);inside(next,viewport);assert.ok(next.width>=360);assert.ok(next.height>=360)
  if(edge.includes('w'))assert.equal(next.x+next.width,rect.x+rect.width)
  if(edge.includes('n'))assert.equal(next.y+next.height,rect.y+rect.height)
  if(!edge.includes('w'))assert.equal(next.x,rect.x)
  if(!edge.includes('n'))assert.equal(next.y,rect.y)
 }
})
