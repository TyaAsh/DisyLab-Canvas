import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import test from 'node:test'
import ts from 'typescript'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
const require=createRequire(import.meta.url)
function compile(file,dependencies={}){
  const context={exports:{},require:name=>name in dependencies?dependencies[name]:require(name)}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,context)
  return context.exports
}
const model=compile('./cameraWheel.ts')
const {wrapCameraWheelIndex:wrap,rebaseCameraWheel:rebase,nearestCameraWheelRow:nearest}=model
const gestures=compile('./wheelGesture.ts')
const {CameraOptionWheel}=compile('./CameraOptionWheel.tsx',{'./cameraWheel':model,'./wheelGesture':gestures})
const {ImageNodePlaceholder}=compile('./ImageNodePlaceholder.tsx')

test('comparison candidates show their task state without offering uploads in any phase',()=>{
  for(const [state,label]of [['pending','等待生成'],['running','正在生成'],['failed','生成失败'],['interrupted','本轮已停止'],['success','结果暂不可预览']]){
    const html=renderToStaticMarkup(React.createElement(ImageNodePlaceholder,{generating:false,comparison:{state},onUpload:()=>{}}))
    assert.match(html,new RegExp(label));assert.match(html,/role="status"/)
    assert.doesNotMatch(html,/type="file"|上传图片/)
  }
})

test('ordinary empty image nodes retain uploads, while active generation retains its loader',()=>{
  const props={generating:false,onUpload:()=>{}}
  const empty=renderToStaticMarkup(React.createElement(ImageNodePlaceholder,props))
  assert.match(empty,/上传图片/);assert.match(empty,/type="file"/)
  const running=renderToStaticMarkup(React.createElement(ImageNodePlaceholder,{...props,generating:true}))
  assert.match(running,/正在生成图片/);assert.doesNotMatch(running,/type="file"/)
})

test('high resolution wheel deltas retain fractional movement while line and page wheels normalize',()=>{
  assert.equal(gestures.wheelPixels(.125,0),.125)
  assert.equal(gestures.wheelPixels(-3,1),-48)
  assert.equal(gestures.wheelPixels(1,2),128)
})

test('carousel consumes one trackpad stroke without jumping across several styles',()=>{
  const state={amount:0,lastEvent:-Infinity,lastStep:-Infinity}
  const results=Array.from({length:20},(_,i)=>gestures.carouselWheelStep(state,8,i*5))
  assert.equal(results.filter(Boolean).length,1)
  assert.equal(gestures.carouselWheelStep(state,-48,500),-1)
  assert.equal(gestures.carouselWheelStep(state,120,1000),1)
})

test('camera motion approaches large wheel notches continuously and is independent of display refresh rate',()=>{
  const start=14,destination=17
  const first=model.advanceCameraWheel(start,destination,1000/60)
  assert.ok(first>start&&first<15)
  const simulate=(fps)=>{let value=start;for(let i=0;i<fps;i++)value=model.advanceCameraWheel(value,destination,1000/fps);return value}
  assert.ok(Math.abs(simulate(60)-simulate(120))<1e-10)
  assert.ok(Math.abs(simulate(60)-destination)<1e-8)
})
test('both ends wrap to their adjacent option, including rapid multiple turns',()=>{
  for(const count of [1,6,7]){
    assert.equal(wrap(-1,count),count-1);assert.equal(wrap(count,count),0)
    assert.equal(wrap(count*200+2,count),2%count)
    assert.equal(wrap(-count*200-1,count),count-1)
  }
  assert.equal(wrap(3,0),0)
})
test('recentring preserves visible items and subpixel progress without reaching an end stop',()=>{
  for(const count of [6,7])for(const position of [0,.35,count-.2,count*4,count*4+.7]){
    const next=rebase(position,count)
    assert.ok(next>=count&&next<count*4)
    assert.ok(Math.abs(wrap(next,count)-wrap(position,count))<1e-10)
    assert.ok(Math.abs((next-position)/count-Math.round((next-position)/count))<1e-10)
  }
})
test('crossing the last/first boundary chooses the nearest copy in the same direction',()=>{
  for(const count of [6,7]){
    assert.equal(nearest(0,count*3-1,count),count*3)
    assert.equal(nearest(count-1,count*2,count),count*2-1)
  }
})
test('mouse-wheel recentering remains continuous across a thousand turns each way',()=>{
  for(const direction of [-1,1]){
    let position=14
    for(let i=1;i<=7000;i++){
      position=rebase(position+direction,7)
      assert.equal(wrap(position,7),wrap(i*direction,7))
      assert.ok(position>=7&&position<28)
    }
  }
})
test('screen readers get one selectable cycle and arrow controls remain enabled at either end',()=>{
  const options=[{id:'auto',name:'自动',guide:''},{id:'black-diffusion',name:'黑柔',guide:''},{id:'anamorphic',name:'变形宽银幕',guide:''}]
  for(const value of ['auto','anamorphic']){
    const html=renderToStaticMarkup(React.createElement(CameraOptionWheel,{label:'镜头',value,options,onChange:()=>{},icon:()=>React.createElement('svg')}))
    assert.equal([...html.matchAll(/aria-selected="true"/g)].length,1)
    assert.equal([...html.matchAll(/role="option"[^>]*aria-hidden="false"/g)].length,options.length)
    assert.doesNotMatch(html,/disabled=""/)
    assert.match(html,/role="listbox"[^>]*tabindex="0"[^>]*aria-activedescendant=/)
  }
})
