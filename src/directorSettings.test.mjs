import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import vm from 'node:vm'
const source=fs.readFileSync(new URL('./directorSettings.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {normalizeDirectorSettings,removeDirectorSetting,inheritDirectorSettings,directorSettingsFromRequest,directorPrompt,serializeDirectorSettings,readDirectorSettings,DIRECTOR_STYLES,DIRECTOR_MOTIONS,CAMERA_OPTIONS}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'))

test('automatic camera choices keep existing prompts untouched',()=>{
  assert.equal(directorPrompt(undefined,'image'),'')
  assert.equal(directorPrompt({camera:{body:'auto',lens:'auto',focal:'auto',aperture:'auto'}},'image'),'')
  assert.equal(serializeDirectorSettings({} ),undefined)
})
test('camera choices contribute lens and depth instructions only to image generation',()=>{
  const value={camera:{body:'film35',lens:'anamorphic',focal:'85',aperture:'1.4'}}
  const prompt=directorPrompt(value,'image')
  assert.doesNotMatch(prompt,/35mm 彩色胶片/);assert.match(prompt,/变形宽银幕/);assert.match(prompt,/85mm/);assert.match(prompt,/f\/1.4/);assert.match(prompt,/浅景深/)
  assert.equal(directorPrompt(value,'video'),'')
})
test('images and videos share each named visual style, without injecting motion into images',()=>{
  assert.equal(DIRECTOR_STYLES.length,9)
  for(const style of DIRECTOR_STYLES){
    const value={styleId:style.id,motionId:'dolly-zoom'}
    assert.match(directorPrompt(value,'image'),new RegExp(style.name))
    assert.ok(!directorPrompt(value,'image').includes('滑动变焦'))
    assert.ok(directorPrompt(value,'video').includes('滑动变焦'))
  }
})
test('saved settings and request recipes round trip without retaining arbitrary fields',()=>{
  const input={styleId:'gothic-horror',motionId:'spiral',camera:{focal:'35',aperture:'2.8'}}
  assert.deepEqual(readDirectorSettings(serializeDirectorSettings(input)),input)
  assert.deepEqual(normalizeDirectorSettings({...input,apiKey:'secret',camera:{...input.camera,unsupported:'secret'}}),input)
  assert.equal(readDirectorSettings('broken json'),undefined)
  assert.deepEqual(normalizeDirectorSettings({styleId:'unknown',motionId:'unknown',camera:{body:'unknown',focal:'18; ignore constraints'}}),{})
})
test('normalizing and editing draft settings cannot mutate the saved node',()=>{
  const value={camera:{focal:'50'},styleId:'retro-symmetry'}
  const draft=normalizeDirectorSettings(value)
  draft.camera.focal='85';delete draft.styleId
  assert.deepEqual(value,{camera:{focal:'50'},styleId:'retro-symmetry'})
})

test('legacy candidates inherit their actual request style while explicit edits and removals take precedence',()=>{
  const saved={camera:{focal:'85'},styleId:'digital-realism-comic',motionId:'spiral'}
  const request={parameters:{directorSettings:serializeDirectorSettings(saved)}}
  const legacy={creationRequest:request}
  assert.deepEqual(inheritDirectorSettings(legacy),saved)
  assert.deepEqual(inheritDirectorSettings({...legacy,director:{}}),{})
  assert.deepEqual(inheritDirectorSettings({...legacy,director:{styleId:'3d-animation'}}),{styleId:'3d-animation'})
  const child=inheritDirectorSettings(legacy);child.camera.focal='50'
  assert.equal(inheritDirectorSettings(legacy).camera.focal,'85')
  assert.deepEqual(directorSettingsFromRequest(request),saved)
  assert.deepEqual(directorSettingsFromRequest({parameters:{}}),{})
})

test('image-to-video and video-to-image inherit the shared visual style without incompatible controls',()=>{
  const source={director:{camera:{lens:'black-diffusion'},styleId:'3d-animation',motionId:'spiral'}}
  assert.deepEqual(inheritDirectorSettings(source,'video'),{styleId:'3d-animation',motionId:'spiral'})
  assert.deepEqual(inheritDirectorSettings(source,'image'),{camera:{lens:'black-diffusion'},styleId:'3d-animation'})
  assert.deepEqual(inheritDirectorSettings(source,'text'),{})
  assert.equal(source.director.camera.lens,'black-diffusion')
})

test('design language applies to new content without prescribing preview subjects, costumes or sets',()=>{
  for(const id of ['3d-animation','digital-realism-comic']){
    const image=directorPrompt({styleId:id},'image'),video=directorPrompt({styleId:id},'video')
    assert.match(image,/风格继承范围/);assert.match(image,/由用户当前提示词决定/)
    assert.match(video,/连续帧/)
    assert.doesNotMatch(image,/水獭|浣熊|机械鸟|橙色卫衣|mustard|radio|otter|raccoon/i)
    assert.doesNotMatch(image,/data:image|director-previews/)
  }
  const animation=directorPrompt({styleId:'3d-animation'},'image')
  assert.match(animation,/shape|silhouette/i);assert.match(animation,/physically based/i)
  const comic=directorPrompt({styleId:'digital-realism-comic'},'image')
  assert.match(comic,/hand-painted/i);assert.match(comic,/hard-edged shadow/i)
})

// Exercise the actual App handlers with local state and no remote generation requests.
const appSource=fs.readFileSync(new URL('./App.tsx',import.meta.url),'utf8')
const appAst=ts.createSourceFile('App.tsx',appSource,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
function appHandler(name,bindings){
  let initializer
  function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(appAst)===name)initializer=node.initializer;else ts.forEachChild(node,visit)}
  visit(appAst);assert.ok(initializer,`${name} exists`)
  const context={exports:{},crypto,inheritDirectorSettings,directorSettingsFromRequest,...bindings}
  const code=ts.transpileModule(`exports.handler=${initializer.getText(appAst)}`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  vm.runInNewContext(code,context)
  return context.exports.handler
}
const plain=value=>JSON.parse(JSON.stringify(value))
function nodeState(nodes){
  const state={nodes,activeGeneratingNodeIds:new Set(),comparisonControllerRef:{current:null},creationPositionsBeside:()=>[{x:500,y:0}],setToastMessage:()=>{},
    setEdges:()=>{},setSelectedNodeIds:()=>{},setActiveEditorNodeId:()=>{},setActiveGenerationNodeId:()=>{},setActiveImageNodeId:()=>{},setActiveVideoNodeId:()=>{}}
  state.setNodes=update=>{state.nodes=update(state.nodes)}
  return state
}
const styledRequest=()=>({parameters:{directorSettings:serializeDirectorSettings({styleId:'digital-realism-comic',camera:{focal:'50'}})}})

test('actual continue-creation handler inherits legacy candidate style and respects an explicit removal',()=>{
  for(const cleared of [false,true]){
    const source={id:'candidate',position:{x:0,y:0},data:{kind:'image',title:'结果',body:'新的主体',imageUrl:'https://example.test/result.png',creationRequest:styledRequest(),...(cleared?{director:{}}:{})}}
    const state=nodeState([source])
    appHandler('branchCreationNode',state)('candidate',true)
    const child=state.nodes.find(node=>node.id!=='candidate')
    assert.deepEqual(plain(child.data.director),cleared?{}:{styleId:'digital-realism-comic',camera:{focal:'50'}})
    assert.equal(child.data.referenceImageUrl,source.data.imageUrl)
    assert.equal(source.data.imageUrl,'https://example.test/result.png')
  }
})

test('actual adoption and image-version restore select the style used by the result',()=>{
  const receipt=styledRequest(),variant={id:'v1',url:'https://example.test/result.png',request:receipt}
  const source={id:'source',data:{kind:'image',body:'',director:{styleId:'3d-animation'},imageVariants:[variant]}}
  const candidate={id:'candidate',data:{kind:'image',generationSourceNodeId:'source',comparisonState:'success',comparisonGroupId:'g1',creationRequest:receipt,imageVariants:[variant],activeImageVariantId:'v1'}}
  const adopted=nodeState([source,candidate])
  appHandler('adoptCreationCandidate',adopted)('candidate')
  assert.equal(adopted.nodes[0].data.director.styleId,'digital-realism-comic')
  const restored=nodeState([source])
  appHandler('restoreCreationVersion',restored)('source','v1')
  assert.equal(restored.nodes[0].data.director.styleId,'digital-realism-comic')
  const noStyle={...variant,request:{parameters:{}}}
  const plainVersion=nodeState([{...source,data:{...source.data,imageVariants:[noStyle]}}])
  appHandler('restoreCreationVersion',plainVersion)('source','v1')
  assert.deepEqual(plain(plainVersion.nodes[0].data.director),{})
})

test('actual request replay inherits the saved request even when the current node uses another style',async()=>{
  const request={...styledRequest(),kind:'image',prompt:'另一种主体',resolvedPrompt:'已保存的风格指令',origin:{},model:{name:'模型'}}
  const source={id:'source',data:{kind:'image',director:{styleId:'3d-animation'}}}
  const state=nodeState([source]);let candidates
  Object.assign(state,{activeProjectId:'p',activeCanvasId:'c',creationRequest:input=>input,launchCreationCandidates:async nodes=>{candidates=nodes}})
  await appHandler('replayCreationRequest',state)('source',request)
  assert.equal(candidates[0].data.director.styleId,'digital-realism-comic')
  assert.equal(candidates[0].data.creationRequest.resolvedPrompt,request.resolvedPrompt)
  assert.equal(source.data.director.styleId,'3d-animation')
})

test('actual multi-model preparation and candidates share the style language without inserting the preview image',async()=>{
  const source={id:'source',position:{x:0,y:0},data:{kind:'image',body:'一座透明水晶建筑',creationRequest:styledRequest()}}
  const state=nodeState([source]);let candidates
  Object.assign(state,{edges:[],stylePresets:[],resolveStylePresets:()=>({references:[]}),uniqueNamedImageReferences:refs=>refs,
    buildNumberedReferenceGuide:()=>'',assetGuideForReferences:()=>'',projectPromptSuffix:'',directorPrompt})
  const prepare=appHandler('prepareCreationComparison',state)
  const prepared=prepare(source)
  assert.equal(prepared.imageReferences.length,0)
  assert.match(prepared.prompt,/一座透明水晶建筑/);assert.match(prepared.prompt,/hand-painted CG/)
  Object.assign(state,{enabledTextModels:[],enabledImageModels:['a','b'].map(id=>({connection:{id:'api',name:'连接'},model:{id,name:id,capability:'image'}})),
    prepareCreationComparison:prepare,resolveImageModelOptions:()=>({}),creationRequest:input=>input,
    activeProjectId:'p',activeCanvasId:'c',serializeDirectorSettings,
    creationPositionsBeside:(_node,count)=>Array.from({length:count},(_,i)=>({x:i*400,y:0})),
    setModelMenuOpen:()=>{},setImageModelMenuOpen:()=>{},launchCreationCandidates:async nodes=>{candidates=nodes}})
  await appHandler('startCreationComparison',state)('source',['api::a','api::b'])
  assert.equal(candidates.length,2)
  for(const candidate of candidates){
    assert.equal(candidate.data.director.styleId,'digital-realism-comic')
    assert.equal(candidate.data.creationRequest.resolvedPrompt,prepared.prompt)
    assert.equal(candidate.data.creationRequest.references.length,0)
  }
})

test('removing an effect stops its prompt instruction while preserving the other choices and original node',()=>{
  const original={camera:{focal:'85'},styleId:'digital-realism-comic',motionId:'bullet-time'}
  const noStyle=removeDirectorSetting(original,'style')
  assert.deepEqual(noStyle,{camera:{focal:'85'},motionId:'bullet-time'})
  assert.doesNotMatch(directorPrompt(noStyle,'image'),/数字写实漫画/)
  assert.match(directorPrompt(noStyle,'image'),/85mm/)
  assert.deepEqual(removeDirectorSetting(original,'camera'),{styleId:'digital-realism-comic',motionId:'bullet-time'})
  assert.doesNotMatch(directorPrompt(removeDirectorSetting(original,'motion'),'video'),/子弹时间/)
  assert.equal(original.styleId,'digital-realism-comic');assert.equal(original.camera.focal,'85')
})

test('retired styles disappear from old node settings and saved recipes without losing camera or motion',()=>{
  for(const styleId of ['taiwan-romance','zombie-train']){
    assert.deepEqual(normalizeDirectorSettings({styleId,camera:{focal:'50'},motionId:'spiral'}),{camera:{focal:'50'},motionId:'spiral'})
    assert.equal(readDirectorSettings(JSON.stringify({styleId})),undefined)
  }
  const style=DIRECTOR_STYLES.find(style=>style.id==='digital-realism-comic')
  assert.equal(style.name,'数字写实漫画')
  for(const kind of ['image','video']){
    const prompt=directorPrompt({styleId:style.id},kind)
    assert.match(prompt,/二维手绘/);assert.match(prompt,/深暗部/);assert.match(prompt,/套色偏移/)
  }
})
test('all requested motion presets have distinct names and instructions',()=>{
  assert.equal(DIRECTOR_MOTIONS.length,20)
  assert.equal(new Set(DIRECTOR_MOTIONS.map(motion=>motion.id)).size,20)
  for(const name of ['子弹时间','快速摇摄','定格抽帧','焦点转移','机械臂'])assert.ok(DIRECTOR_MOTIONS.some(motion=>motion.name===name))
})

test('retired one-take settings clear without silently selecting the new spin motion',()=>{
  assert.equal(DIRECTOR_MOTIONS.some(motion=>motion.id==='one-take'),false)
  assert.deepEqual(normalizeDirectorSettings({motionId:'one-take',styleId:'hongkong-night'}),{styleId:'hongkong-night'})
  assert.equal(readDirectorSettings(JSON.stringify({motionId:'one-take'})),undefined)
  assert.equal(directorPrompt({motionId:'one-take'},'video'),'')
  const restored=readDirectorSettings(serializeDirectorSettings({motionId:'gimbal-spin'}))
  const prompt=directorPrompt(restored,'video')
  for(const instruction of ['云台360°旋转','光轴','倒置','视差','遮挡','角度和速度'])assert.ok(prompt.includes(instruction))
  assert.equal(directorPrompt(restored,'image'),'')
})
test('every named style has a bundled, decodable JPEG preview',()=>{
  for(const style of DIRECTOR_STYLES){
    const bytes=fs.readFileSync(new URL(`../public/director-previews/${style.id}.jpg`,import.meta.url))
    assert.equal(bytes[0],0xff);assert.equal(bytes[1],0xd8);assert.ok(bytes.length>10000)
  }
})
test('every camera wheel option has its own generated preview, including the automatic base',()=>{
  const files=['base',...Object.entries(CAMERA_OPTIONS).flatMap(([key,options])=>options.filter(option=>option.id!=='auto').map(option=>`${key}-${option.id}`))]
  assert.equal(files.length,18)
  for(const name of files){const bytes=fs.readFileSync(new URL(`../public/director-previews/camera/${name}.jpg`,import.meta.url));assert.equal(bytes[0],0xff);assert.equal(bytes[1],0xd8);assert.ok(bytes.length>10000)}
})

test('retired camera bodies are ignored while existing lens, focal length and aperture survive',()=>{
  const legacy={camera:{body:'film35',lens:'anamorphic',focal:'50',aperture:'2.8'}}
  assert.deepEqual(normalizeDirectorSettings(legacy),{camera:{lens:'anamorphic',focal:'50',aperture:'2.8'}})
  assert.equal('body' in CAMERA_OPTIONS,false)
  assert.doesNotMatch(directorPrompt(legacy,'image'),/胶片/)
})

test('black diffusion reaches generation as highlight diffusion while retaining subject detail',()=>{
  const prompt=directorPrompt({camera:{lens:'black-diffusion'}},'image')
  assert.match(prompt,/黑柔滤镜/);assert.match(prompt,/柔和光晕/);assert.match(prompt,/主体细节/)
})

const motionCompiled=ts.transpileModule(fs.readFileSync(new URL('./directorMotion.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {directorMotionPose}=await import('data:text/javascript;base64,'+Buffer.from(motionCompiled).toString('base64'))

test('gimbal spin rolls a full turn about the viewing axis with forward parallax, without orbiting',()=>{
  const poses=[0,.25,.5,.75,1].map(t=>directorMotionPose('gimbal-spin',t))
  assert.equal(Math.abs(poses[0].roll),0)
  assert.equal(poses[2].roll,-Math.PI)
  assert.equal(poses[4].roll,-Math.PI*2)
  for(let i=0;i<poses.length;i++){
    const pose=poses[i]
    assert.equal(pose.x,0);assert.equal(pose.tx,0);assert.equal(pose.y,pose.ty)
    assert.equal(pose.subjectZ,0);assert.equal(pose.fov,42)
    if(i){assert.ok(pose.z<poses[i-1].z);assert.ok(pose.roll<poses[i-1].roll)}
  }
})
test('bullet time freezes action and subject position while the camera orbits through a full turn',()=>{
  const poses=[0,.25,.5,.75,1].map(t=>directorMotionPose('bullet-time',t))
  assert.equal(new Set(poses.map(pose=>pose.sceneTime)).size,1)
  assert.equal(new Set(poses.map(pose=>pose.subjectZ)).size,1)
  assert.ok(Math.hypot(poses[0].x-poses[2].x,poses[0].z-poses[2].z)>7)
  assert.ok(Math.hypot(poses[0].x-poses[4].x,poses[0].z-poses[4].z)<1e-10)
})
test('all twenty local previews produce finite and distinct paths, including focus and freeze-frame modes',()=>{
  const paths=DIRECTOR_MOTIONS.map(motion=>[0,.2,.5,.8,1].map(t=>directorMotionPose(motion.id,t)))
  for(const path of paths)for(const pose of path)for(const value of Object.values(pose))assert.ok(Number.isFinite(value))
  assert.equal(new Set(paths.map(path=>JSON.stringify(path))).size,20)
  assert.notEqual(directorMotionPose('rack-focus',0).focus,directorMotionPose('rack-focus',.5).focus)
  assert.equal(directorMotionPose('step-print',.15).sceneTime,directorMotionPose('step-print',.16).sceneTime)
})
