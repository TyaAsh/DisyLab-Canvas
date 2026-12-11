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
const model=compile('./storyboardModel.ts')
const thumbnail=compile('./VideoReferenceThumbnail.tsx',{'./localDb':{loadHistoryMedia:async()=>null}})
const popover=compile('./useAnchoredPopover.ts')
const select=compile('./skill-ui/AgentSelect.tsx',{'../useAnchoredPopover':popover})
const {StoryboardSequence}=compile('./StoryboardSequence.tsx',{'./storyboardModel':model,'./VideoReferenceThumbnail':thumbnail,'./skill-ui/AgentSelect':select})
const noop=()=>{}
const render=(shot,{videoSources=new Map(),availableIds=new Set(['original-image']),...extra}={})=>renderToStaticMarkup(React.createElement(StoryboardSequence,{
  board:{title:'参考素材验收',shots:[shot]},busy:false,progress:null,runningIds:new Set(),availableIds,videoSources,imageSources:new Map([['original-image','https://example.invalid/existing.png']]),availableMedia:[],onAddExisting:noop,onChange:noop,onMove:noop,onRemove:noop,onAdd:noop,onSync:noop,onGenerate:noop,onLocate:noop,onCompose:noop,onStop:noop,onClose:noop,...extra,
}))
const image={id:'shot-1',nodeId:'original-image',sourceKind:'image',title:'已有图片',prompt:'保持产品外观',seconds:4,locked:false}
test('existing image shots show the original thumbnail and allow preparing video while composition waits',()=>{
  const html=render(image)
  assert.match(html,/<img[^>]+src="https:\/\/example.invalid\/existing.png"/)
  assert.match(html,/>图片转视频<\/button>/)
  assert.match(html,/<button disabled=""[^>]*>本地合成成片<\/button>/)
  assert.match(html,/视频就绪 0 \/ 1/)
})
test('a derived video takes over the image shot preview; locking prevents edits and regeneration',()=>{
  const html=render({...image,videoNodeId:'derived-video',locked:true},{videoSources:new Map([['derived-video',{mediaId:'durable-video'}]])})
  assert.match(html,/aria-label="查看镜头 1 的视频"/)
  assert.doesNotMatch(html,/src="https:\/\/example.invalid\/existing.png"/)
  assert.match(html,/<textarea[^>]+disabled=""/)
  assert.match(html,/<button disabled=""[^>]*>[^<]*<svg[\s\S]*?<\/svg>编辑视频镜头<\/button>/)
  assert.match(html,/视频就绪 1 \/ 1/)
  assert.match(html,/<button title="按当前镜头顺序在本地合成">本地合成成片<\/button>/)
})
test('legacy video shots remain compatible with existing boards',()=>{
  const html=render({...image,nodeId:'legacy-video',sourceKind:undefined},{availableIds:new Set(['legacy-video']),videoSources:new Map([['legacy-video',{mediaId:'existing-video'}]])})
  assert.match(html,/>编辑镜头<\/button>/)
  assert.match(html,/aria-label="查看镜头 1 的视频"/)
  assert.doesNotMatch(html,/>图片转视频<\/button>/)
})

test('finished shots expose editing and continuation without unlocking or regenerating the original',()=>{
  const html=render({...image,nodeId:'legacy-video',sourceKind:'video',locked:true},{availableIds:new Set(['legacy-video']),videoSources:new Map([['legacy-video',{mediaId:'existing-video'}]]),onContinue:noop,onEditVideo:noop})
  assert.match(html,/<button disabled="" title="打开现有剪辑器，保留原视频版本">剪辑<\/button>/)
  assert.match(html,/<button title="提取此镜尾帧，创建下一镜头草稿；确认后才生成">尾帧续拍<\/button>/)
  assert.doesNotMatch(html,/>生成此镜头<\/button>/)
})
