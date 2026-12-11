import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const compile = async path => ts.transpileModule(await readFile(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText.replace("'./videoRecreationEvidence'", JSON.stringify(evidenceModule))
const data = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const evidenceModule = data(ts.transpileModule(await readFile(new URL('./videoRecreationEvidence.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText)
const evidence = await import(evidenceModule)
const recreation = await import(data(await compile('./videoRecreation.ts')))
const whole = await import(data((await compile('./videoRecreationWhole.ts'))
  .replace("'./videoRecreation'", JSON.stringify(data(await compile('./videoRecreation.ts'))))
  .replace("'./referenceMediaValidation'", JSON.stringify(data(await compile('./referenceMediaValidation.ts'))))))
const recovery = await import(data((await compile('./videoRecreationRecovery.ts')).replace("'./videoRecreation'", JSON.stringify(data(await compile('./videoRecreation.ts'))))))
const canvasAssets = await import(data(await compile('./videoRecreationCanvas.ts')))
const layouts = await import(data(await compile('./videoRecreationLayout.ts')))
const scopes = await import(data(await compile('./videoRecreationSessions.ts')))
const workflow = await import(data(await compile('./videoRecreationWorkflow.ts')))
const recreationGraph = await import(data((await compile('./videoRecreationGraph.ts'))
  .replace("'./videoRecreationLayout'", JSON.stringify(data(await compile('./videoRecreationLayout.ts'))))
  .replace("'./videoRecreation'", JSON.stringify(data(await compile('./videoRecreation.ts'))))
  .replace("'./videoRecreationWhole'", JSON.stringify(data((await compile('./videoRecreationWhole.ts'))
    .replace("'./videoRecreation'", JSON.stringify(data(await compile('./videoRecreation.ts'))))
    .replace("'./referenceMediaValidation'", JSON.stringify(data(await compile('./referenceMediaValidation.ts')))))))))
const { parseRecreationPlan, recreationPlanIssue, recreationRequestSeconds, recreationFrameTimes, selectRecreationFrames, splitRecreationShot, recreationKeyframeSignature, emptyRecreationDraft, requestsVideoRecreation } = recreation

test('local frame quality excludes black and overexposed openings and selects readable frames within the same shot', () => {
  const make=(pixel)=>{const data=new Uint8ClampedArray(16*16*4);for(let y=0;y<16;y++)for(let x=0;x<16;x++){const i=(y*16+x)*4;data[i]=data[i+1]=data[i+2]=pixel(x,y);data[i+3]=255}return evidence.recreationFrameQuality(data,16,16)}
  const black=make(()=>0),white=make(()=>255),clear=make((x,y)=>(x+y)%2?220:30)
  assert.equal(black.usable,false);assert.equal(white.usable,false);assert.equal(clear.usable,true)
  const frames=[{time:0,image:'black',quality:black},{time:.3,image:'clear',quality:clear},{time:1,image:'white',quality:white},{time:1.3,image:'next-shot',quality:clear}]
  assert.equal(recreation.recreationBestFrame(frames,0,0,1).image,'clear')
  assert.equal(recreation.recreationBestFrame(frames,1,.9,1.2).image,'white')
  assert.equal(recreation.recreationBestFrame([{time:0,image:'legacy'}],0).image,'legacy')
  assert.equal(recreation.recreationBestFrame([],0),undefined)
  assert.equal(recreation.recreationBestFrame(frames,2,2,3),undefined)
})

test('readable model-selected reference moments are used and fractional source timing is not silently sped up', () => {
  const plan=parseRecreationPlan(JSON.stringify({...rawPlan(),shots:[{start:0,end:6.06,prompt:'保留动作',referenceTime:2.2,motion:{events:[{time:2,action:'换装'}]}}]}),6.06)
  const draft={...emptyRecreationDraft(),metadata:{seconds:6.06,width:720,height:1280},plan,frames:[{time:2,image:'before',change:0},{time:2.2,image:'selected',change:0},{time:3,image:'midpoint',change:0}]}
  assert.equal(recreation.recreationReviewSamples(draft,1)[0].frame.image,'selected')
  assert.match(whole.recreationWholePrompt(draft,6),/"time":2,"action":"换装"/)
  assert.match(whole.recreationWholePrompt({...draft,durationMode:'custom',durationSeconds:12},12),/"time":3.96,"action":"换装"/)
  assert.equal(parseRecreationPlan(JSON.stringify({...rawPlan(),shots:[{start:0,end:6,prompt:'x',referenceTime:99}]}),6).shots[0].referenceTime,undefined)
})

test('audio energy detects regular onsets without inventing BPM for speech-like irregular sounds or silence', () => {
  const pcm=(times)=>{const samples=new Float32Array(5000);for(const time of times)for(let i=Math.floor(time*1000);i<time*1000+20;i++)samples[i]=.5;return samples}
  const measured=evidence.recreationAudioEvidence([pcm([.5,1,1.5,2,2.5,3,3.5,4])],1000)
  assert.equal(measured.status,'measured');assert.equal(measured.bpm,120);assert.deepEqual(measured.onsetTimes,[.5,1,1.5,2,2.5,3,3.5,4])
  assert.equal(evidence.recreationAudioEvidence([pcm([.5,.93,1.7,2.05,3.1])],1000).bpm,undefined)
  assert.deepEqual(evidence.recreationAudioEvidence([new Float32Array(1000)],1000),{status:'silent',onsetTimes:[]})
  assert.equal(evidence.recreationAudioEvidence([],1000).status,'unavailable')
})

test('optional motion observations reject invalid coordinates, out-of-shot events and oversized model text', () => {
  const parsed=evidence.parseRecreationMotion({bounds:{x:90,y:0,width:20,height:50},events:[{time:-1,action:'early'},{time:2,action:'turn'},{time:7,action:'late'},{time:'3',action:'guessed'}],anchors:Array(10).fill('anchor'),subject:'a'.repeat(900)},0,6)
  assert.equal(parsed.bounds,undefined);assert.deepEqual(parsed.events,[{time:2,action:'turn'}]);assert.equal(parsed.anchors.length,4);assert.equal(parsed.subject.length,500)
  assert.deepEqual(evidence.parseRecreationMotion({bounds:{x:10,y:20,width:40,height:50}},0,6).bounds,{x:10,y:20,width:40,height:50})
})

test('outfit changes bind references to precise events without replacing the confirmed identity', () => {
  const plan=parseRecreationPlan(JSON.stringify({...rawPlan(),shots:[{start:0,end:6,prompt:'连续变装',motion:{camera:'固定机位',events:[{time:2,action:'换蓝色服装，手臂沿原轨迹继续',referenceImages:[2,2,9]},{time:4,action:'换黑色服装',referenceImages:[3]}]}}],risks:[{kind:'overlay',detail:'光标点击、贴纸弹跳和音效应在成片中另行对齐核对'},{kind:'unverified',detail:'不能写入'}]}),6,3)
  assert.deepEqual(plan.shots[0].motion.events[0].referenceImages,[2])
  assert.equal(plan.risks.length,1)
  const prompt=whole.recreationWholePrompt({...emptyRecreationDraft(),brief:'保持人物身份，三套服装依次变装',metadata:{seconds:6,width:1080,height:1920},plan},6)
  assert.match(prompt,/"time":2.*"referenceImages":\[2\]/)
  assert.match(prompt,/保持已确认的人物身份/)
  assert.match(prompt,/不将它们作为首尾帧插值/)
  assert.match(recreation.recreationAnalysisPrompt({...emptyRecreationDraft(),plan}),/可能需要后期对齐/)
})

test('measured motion and audio reach the final request with retimed actions and preserved replacement precedence', () => {
  const plan=parseRecreationPlan(JSON.stringify({...rawPlan(),shots:[{start:0,end:6,prompt:'仅替换主角',motion:{camera:'固定机位',subject:'人物前倾后靠',bounds:{x:20,y:10,width:60,height:80},events:[{time:3,action:'转身'}],anchors:['右侧窗框']}}]}),6)
  const draft={...emptyRecreationDraft(),durationMode:'custom',durationSeconds:12,metadata:{seconds:6,width:1280,height:720},plan,reviewNotes:'第3秒不要推镜，只修正相机运动',audio:true,evidence:{version:1,sampledFrames:12,firstFrameTime:.3,firstFrameUsable:true,suspectedCuts:[3],audio:{status:'measured',onsetTimes:[1,2,3],bpm:120}}}
  const prompt=whole.recreationWholePrompt(draft,12)
  assert.match(prompt,/"time":6,"action":"转身"/);assert.match(prompt,/坐标为画幅百分比/);assert.match(prompt,/目标外观和用户最终修改优先/);assert.match(prompt,/第3秒不要推镜/);assert.match(prompt,/突变时刻.*\[2,4,6\]/)
  assert.ok(!whole.recreationWholePrompt({...draft,audio:false},12).includes('120 BPM'))
  assert.match(recreation.recreationAnalysisPrompt(draft),/不捏造精确坐标或眨眼检测/)
  assert.match(recreation.recreationAnalysisPrompt(draft),/machineEvidence/)
})

test('editing a submitted recreation keeps inputs in a separate version and leaves every original receipt intact', () => {
  const draft={...emptyRecreationDraft(),brief:'替换主角',source:{mediaId:'source',name:'原片'},brandImages:['identity'],metadata:{seconds:6,width:1280,height:720},frames:[{time:0,image:'sample'}],plan:{summary:'分析',shots:[{id:'shot',start:0,end:6,prompt:'动作'}]},reviewPreview:{submitted:true,taskId:'paid-image',sourceUrl:'https://cdn.test/preview',mediaId:'',signature:'preview-v1'},wholeVideo:{submitted:true,taskId:'paid-video',mediaId:'',signature:'video-v1',seconds:6},keyframes:{shot:{mediaId:'saved-frame',signature:'frame-v1'}},clips:{},wholeConfirmation:{signature:'video-v1',confirmedAt:'before'},soundtrack:{mediaId:'audio',signature:'sound-v1'},updatedAt:'before'}
  const original=structuredClone(draft)
  assert.equal(workflow.recreationHasSubmittedWork(draft),true)
  for (const step of ['source','shots','frames']) {
    const copy=workflow.editableRecreationCopy(draft,step)
    for(const field of ['source','brandImages','metadata','frames','brief','imageModelKey','videoModelKey'])assert.deepEqual(copy[field],draft[field])
    assert.equal(Boolean(copy.plan),step!=='source')
    for(const field of ['reviewPreview','wholeVideo','result','soundtrack','wholeConfirmation','updatedAt'])assert.equal(copy[field],undefined)
    assert.deepEqual(copy.keyframes,{});assert.deepEqual(copy.clips,{})
    assert.equal(workflow.recreationHasSubmittedWork(copy),false)
    copy.source.name='改过的原片'
    assert.deepEqual(draft,original)
  }
})

test('stopping releases the workflow even when a dependency ignores cancellation', async () => {
  const controller=new AbortController()
  let resolveWork
  const pending=workflow.waitForRecreationWork(()=>new Promise(resolve=>{resolveWork=resolve}),controller.signal)
  controller.abort()
  await assert.rejects(pending,{name:'AbortError'})
  resolveWork()
  await Promise.resolve()
  let called=false
  await assert.rejects(workflow.waitForRecreationWork(async()=>{called=true},controller.signal),{name:'AbortError'})
  assert.equal(called,false)
  await workflow.waitForRecreationWork(async()=>{},new AbortController().signal)
})

test('a video-settings revision reuses saved previews but leaves pending receipts with the original version', () => {
  const draft={...emptyRecreationDraft(),reviewRevision:2,reviewPreview:{mediaId:'saved-board',nodeId:'original-preview-node',submitted:true,signature:'approved',sourceUrl:'https://cdn.test/board'},keyframes:{saved:{mediaId:'saved-frame',nodeId:'original-frame-node',signature:'frame'},pending:{mediaId:'',submitted:true,taskId:'paid-frame',signature:'waiting'}},wholeVideo:{mediaId:'',submitted:true,taskId:'paid-video',signature:'video',seconds:6}}
  const copy=workflow.editableRecreationCopy(draft,'frames',true)
  assert.deepEqual(copy.reviewPreview,{...draft.reviewPreview,nodeId:undefined})
  assert.equal(copy.keyframes.saved.nodeId,undefined)
  assert.equal(draft.reviewPreview.nodeId,'original-preview-node')
  assert.equal(draft.keyframes.saved.nodeId,'original-frame-node')
  assert.equal(copy.reviewRevision,2)
  assert.deepEqual(Object.keys(copy.keyframes),['saved'])
  assert.equal(copy.wholeVideo,undefined)
  assert.equal(draft.wholeVideo.taskId,'paid-video')
  assert.equal(draft.keyframes.pending.taskId,'paid-frame')
  assert.equal(workflow.editableRecreationCopy({...draft,reviewPreview:{mediaId:'',submitted:true,taskId:'paid-board',signature:'waiting'}},'frames',true).reviewPreview,undefined)
})

test('automatic video matching excludes incompatible modes, media, resolution, duration and prompts', () => {
 const draft={...emptyRecreationDraft(),metadata:{seconds:6,width:1280,height:720},durationMode:'custom',durationSeconds:6,resolution:'720p',brandImages:[]}
 const profile={minSeconds:4,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:4,videos:1,editing:true,inheritsSource:true}
 const options=[{key:'reference-only',whole:{...profile,editing:false}},{key:'wrong-resolution',whole:{...profile,resolutions:['1080p']}},{key:'wrong-media',whole:profile,mediaLimits:{seconds:[8,30]}},{key:'disconnected',whole:profile,issue:'连接不可用'},{key:'usable',whole:profile}]
 const matched=whole.matchRecreationVideoModels(draft,options)
 assert.equal(matched.selected.key,'usable');assert.deepEqual(matched.eligible.map(x=>x.key),['usable'])
 assert.equal(whole.matchRecreationVideoModels({...draft,durationSeconds:10},options).selected,undefined)
 assert.equal(whole.matchRecreationVideoModels({...draft,brandImages:['a','b','c','d']},options).selected,undefined)
})

test('recreation failures retain upload causes and hide credentials and signed URL queries', () => {
 const error=Object.assign(new Error('参考图片 2 上传失败'),{detail:'官方图床：Invalid token private-key；临时备用：HTTP 502 https://key:password@media.example.test/ref.png?Signature=private-signature。视频生成尚未提交。'})
 const message=recreation.recreationErrorMessage(error,['private-key'])
 assert.match(message,/参考图片 2/);assert.match(message,/Invalid token/);assert.match(message,/HTTP 502/)
 assert.match(message,/视频生成尚未提交/)
 for(const secret of ['private-key','private-signature','password','Signature='])assert.equal(message.includes(secret),false)
 assert.equal(recreation.recreationErrorMessage(new Error('文件为空')),'文件为空')
})

test('direct replacement without a preview uses only its shared identity references', async () => {
 const plan=parseRecreationPlan(JSON.stringify({...rawPlan(),subjects:[{source:'黑帽主角',target:'橙色吉祥物',identity:'黑帽、蓝眼、棕色服装',referenceImages:[1,1,0,2,'1']}]}),6,1)
 assert.deepEqual(plan.subjects[0].referenceImages,[1])
 const draft={...emptyRecreationDraft(),previewMode:undefined,brandImages:['identity-image'],metadata:{seconds:6,width:1280,height:720},plan}
 const profile={minSeconds:1,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:1,videos:1,editing:true}
 assert.equal(recreation.recreationUsesStoryboard(draft),false)
 assert.equal(whole.recreationWholeIssue(draft,profile),undefined)
 assert.match(whole.recreationWholeIssue(draft,{...profile,editing:false}),/视频编辑/)
 assert.match(whole.recreationWholeIssue({...draft,referenceMode:'storyboard'},profile),/无法同时接收/)
 const signature=await whole.recreationWholeSignature(draft,'provider')
 assert.equal(signature,await whole.recreationWholeSignature({...draft,keyframes:{irrelevant:{mediaId:'inconsistent-preview',signature:'changed'}}},'provider'))
 assert.notEqual(signature,await whole.recreationWholeSignature({...draft,plan:{...plan,subjects:plan.subjects.map(s=>({...s,identity:'新服装'}))}},'provider'))
 const prompt=whole.recreationWholePrompt(draft,6)
 assert.match(prompt,/黑帽主角/);assert.match(prompt,/橙色吉祥物/);assert.match(prompt,/蓝眼/)
 assert.match(prompt,/原视频连续的身体运动/);assert.match(prompt,/不是按时间排列的首尾帧/)
 assert.ok(!prompt.includes('最后一张图片是用户已确认的整体画面预览图'))
 assert.match(recreationGraph.recreationPlanBody(draft),/全片统一身份/)
 assert.match(recreationGraph.recreationPlanBody(draft),/黑帽主角 → 橙色吉祥物/)
})

test('unified review previews keep corrections in the final request, recover by signature and survive output retiming', async () => {
 const draft={...emptyRecreationDraft(),plan:parseRecreationPlan(JSON.stringify(rawPlan()),6),source:{name:'source.mp4',mediaId:'source'},brandImages:['identity'],imageModelKey:'image',videoModelKey:'video',metadata:{seconds:6,width:1280,height:720},reviewNotes:'杯子用蓝色，角色服装固定'}
 const signature=await recreation.recreationReviewSignature(draft,'provider')
 assert.equal(signature,await recreation.recreationReviewSignature({...draft,durationMode:'custom',durationSeconds:10,audio:true},'provider'))
 assert.notEqual(signature,await recreation.recreationReviewSignature({...draft,reviewNotes:'红色杯子'},'provider'))
 assert.match(recreation.recreationReviewPrompt(draft),/同一次图像生成/)
 assert.match(recreation.recreationReviewPrompt(draft),/杯子用蓝色/)
 assert.match(whole.recreationWholePrompt(draft,6),/杯子用蓝色/)
 assert.notEqual(await whole.recreationWholeSignature(draft,'provider'),await whole.recreationWholeSignature({...draft,reviewNotes:'红杯'},'provider'))
 const pending={...draft,reviewPreview:{mediaId:'',signature,submitted:true,taskId:'original-preview'}}
 assert.equal(recreation.recreationResumeStage(pending),'frames')
 const restored=await recovery.recoverRecreationMedia(pending,[{role:'review',signature,mediaId:'saved-board',nodeId:'board-node'}],async id=>id==='saved-board')
 assert.equal(restored.reviewPreview.mediaId,'saved-board');assert.equal(restored.reviewPreview.taskId,'original-preview')
})

test('review references match representative shot times and the model image capacity', () => {
 const shots=Array.from({length:8},(_,i)=>({id:`s${i}`,start:i,end:i+1,observation:`动作${i}`,prompt:`画面${i}`,camera:'跟拍',caption:''}))
 const draft={...emptyRecreationDraft(),brandImages:['ip'],plan:{summary:'',preserve:'原服装与配角',replace:'只换主角',shots},frames:Array.from({length:16},(_,i)=>({time:i/2,image:`frame${i}`,change:0}))}
 const samples=recreation.recreationReviewSamples(draft,6)
 const selected=recreation.recreationReviewShots(draft)
 assert.equal(samples.length,6)
 for(const [i,{frame,shotNumber}] of samples.entries()) {
  assert.equal(shotNumber,selected[i].shotNumber)
  assert.equal(frame.time,(selected[i].shot.start+selected[i].shot.end)/2)
 }
 assert.equal(recreation.recreationReviewSamples(draft,1).length,1)
 assert.equal(recreation.recreationReviewSamples(draft,0).length,0)
 const prompt=recreation.recreationReviewPrompt(draft,samples)
 const data=JSON.parse(prompt.split('\n').find(line=>line.startsWith('用户确认的设定')).split('：').slice(1).join('：'))
 assert.equal(data.sourceFrames[0].imageNumber,2)
 assert.deepEqual(data.sourceFrames.map(frame=>frame.sourceShot),selected.map(item=>item.shotNumber))
 assert.deepEqual(data.timeline.map(shot=>shot.panel),[1,2,3,4,5,6])
 assert.match(prompt,/用户最终修改与 brief > subjects/)
 assert.match(recreation.recreationAnalysisPrompt(draft),/不得擅自改成广告/)
 assert.match(recreation.recreationKeyframePrompt(draft,shots[0]),/沿用原片服装/)
 const final=whole.recreationWholePrompt({...draft,metadata:{seconds:8,width:1280,height:720}},8)
 assert.ok(!final.includes('sourceAction'))
 assert.ok(!final.includes('previewPanels'))
 assert.ok(!final.includes('用户最终修改与 brief > subjects'))
})

test('identity mappings must stay assigned to valid reference images before a paid request', () => {
 const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6),draft={...emptyRecreationDraft(),plan,brandImages:['one','two'],metadata:{seconds:6,width:1280,height:720}}
 const profile={minSeconds:1,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1,editing:true}
 assert.match(whole.recreationWholeIssue(draft,profile),/谁对应哪张/)
 const subject={id:'a',source:'戴帽子的人',target:'我的角色',identity:'固定脸型',referenceImages:[]}
 assert.equal(whole.recreationWholeIssue({...draft,plan:{...plan,subjects:[subject]}},profile),undefined)
 assert.equal(whole.recreationSubjectIssue({...draft,plan:{...plan,subjects:[subject]}}),undefined)
 assert.match(whole.recreationSubjectIssue({...draft,plan:{...plan,subjects:[{...subject,target:''}]}}),/目标主体/)
 assert.match(whole.recreationWholeIssue({...draft,plan:{...plan,subjects:[{...subject,referenceImages:[3]}]}},profile),/已移除/)
 assert.equal(whole.recreationWholeIssue({...draft,plan:{...plan,subjects:[{...subject,referenceImages:[1]}]}},profile),undefined)
})

test('bus edit brief binds the approved references without replaying contradictory source analysis', () => {
 const draft={...emptyRecreationDraft(),brief:'把原片出现的大巴车全部换成参考图里的紫色巴士',brandImages:['side','front'],metadata:{seconds:6.687,width:1280,height:720},reviewPreview:{mediaId:'approved',signature:'approved'},reviewNotes:'车身固定紫色，保留参考图的银行标识',plan:{summary:'原片里有红色和蓝色大巴',preserve:'保留原来的红色车身',replace:'替换大巴',subjects:[{id:'bus',source:'原片所有大巴车',target:'紫色广告巴士',identity:'紫色车身、银行标识和大象图案',referenceImages:[1,2]}],shots:[{id:'s',start:0,end:6.687,observation:'红色大巴驶过',prompt:'保持红色车身',camera:'跟拍',caption:''}]}}
 const prompt=whole.recreationWholePrompt(draft,7)
 assert.match(prompt,/把【原片所有大巴车】全部替换成【紫色广告巴士】/)
 assert.match(prompt,/@image1、@image2/)
 assert.match(prompt,/@image3 是已确认的替换效果预览/)
 assert.match(prompt,/全片所有出现位置/)
 assert.match(prompt,/保留范围不包括.*旧外观/)
 assert.match(prompt,/最终修正.*银行标识/)
 for(const stale of ['保留原来的红色车身','红色大巴驶过','保持红色车身','sourceAction','"subjects"'])assert.ok(!prompt.includes(stale),stale)
 assert.ok(prompt.length<1200)
 assert.ok(!whole.recreationWholePrompt({...draft,reviewPreview:undefined},7).includes('@image3'))
 assert.equal(recreation.recreationResumeStage({...draft,wholeVideo:{mediaId:'returned',signature:'s',seconds:7}}),'result')
})

test('mixed image and text subjects do not require an image for every scene or prop', () => {
 const plan=parseRecreationPlan(JSON.stringify({...rawPlan(),subjects:[
  {kind:'character',source:'人类主角',target:'我的IP',identity:'固定比例',referenceImages:[1]},
  {kind:'scene',source:'背景',target:'雨后山谷',identity:'保留原构图',referenceImages:[]},
  {kind:'prop',source:'水面',target:'带细小涟漪的水面',identity:'保持位置',referenceImages:[]}
 ]}),6,1)
 const draft={...emptyRecreationDraft(),plan,brandImages:['ip-image'],metadata:{seconds:6,width:1280,height:720}}
 const profile={minSeconds:1,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1,editing:true}
 assert.equal(whole.recreationWholeIssue(draft,profile),undefined)
 assert.equal(whole.recreationSubjectIssue(draft),undefined)
 assert.match(whole.recreationWholePrompt(draft,6),/目标仅按以下文字描述修改/)
 assert.match(recreation.recreationReviewPrompt(draft),/referenceImages 为空.*文字/)
})

test('historical storyboard requests keep their original signature and remain recoverable', async () => {
 const draft={...emptyRecreationDraft(),referenceMode:undefined,metadata:{seconds:6,width:1280,height:720},plan:parseRecreationPlan(JSON.stringify(rawPlan()),6)}
 const expected=await recreation.recreationSignature({source:draft.source,brief:draft.brief,transcript:draft.transcript,brand:draft.brandImages,plan:draft.plan,previews:draft.plan.shots.map(shot=>draft.keyframes[shot.id]?.signature),model:draft.videoModelKey,baseUrl:'provider',seconds:6,ratio:draft.ratio,resolution:draft.resolution,audio:draft.audio,captions:draft.captions,revision:0})
 assert.equal(recreation.recreationUsesStoryboard(draft),true)
 assert.equal(await whole.recreationWholeSignature(draft,'provider'),expected)
 assert.match(whole.recreationWholePrompt(draft,6),/最后一张图片是用户已确认的整体画面预览图/)
 const pending={...draft,wholeVideo:{signature:expected,taskId:'already-paid',mediaId:'',seconds:6}}
 assert.equal(recreation.recreationResumeStage(pending),'frames')
})

test('final storyboard timeline binds every approved frame to its output interval and corrections', () => {
 const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6)
 const draft={...emptyRecreationDraft(),referenceMode:'storyboard',metadata:{seconds:6,width:1280,height:720},durationMode:'custom',durationSeconds:12,plan:{...plan,shots:plan.shots.map((shot,i)=>({...shot,previewNotes:`修正${i+1}`}))}}
 const prompt=whole.recreationWholePrompt(draft,12)
 const timeline=JSON.parse(prompt.split('\n').find(line=>line.startsWith('{'))).timeline
 assert.equal(timeline.length,plan.shots.length)
 for(const [i,shot] of plan.shots.entries()) {
  assert.equal(timeline[i].storyboardFrame,i+1)
  assert.equal(timeline[i].start,shot.start*2)
  assert.equal(timeline[i].end,shot.end*2)
  assert.equal(timeline[i].visual,shot.prompt)
  assert.equal(timeline[i].camera,shot.camera)
  assert.equal(timeline[i].correction,`修正${i+1}`)
 }
})

test('replacement rules distinguish multiple IPs, scenes and props instead of redesigning every character', () => {
 const subjects=[{kind:'character',source:'主角A',target:'吉祥物A',identity:'黑帽',referenceImages:[1,2]},{kind:'character',source:'配角B',target:'吉祥物B',identity:'红衣',referenceImages:[3]},{kind:'scene',source:'街道',target:'雪山',identity:'背景雪山布局',referenceImages:[4]},{kind:'prop',source:'铁剑',target:'铜剑',identity:'铜色剑身',referenceImages:[5]}]
 const plan=parseRecreationPlan(JSON.stringify({...rawPlan(),preserve:'人物动作、其他道具和原有运镜',subjects}),6,5)
 assert.deepEqual(plan.subjects.map(s=>s.kind),['character','character','scene','prop'])
 assert.deepEqual(plan.subjects[0].referenceImages,[1,2])
 const draft={...emptyRecreationDraft(),plan,brandImages:['a-front','a-side','b','scene','prop'],metadata:{seconds:6,width:1280,height:720}}
 const profile={minSeconds:1,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1,editing:true}
 assert.equal(whole.recreationWholeIssue(draft,profile),undefined)
 const prompt=whole.recreationWholePrompt(draft,6)
 for(const word of ['吉祥物A','吉祥物B','雪山','铜剑','未指定修改的内容'])assert.ok(prompt.includes(word))
 assert.ok(recreation.recreationAnalysisPrompt(draft).includes('不限于主角'))
})

test('single-shot revisions invalidate only their own preview and preserve the previous image', async () => {
  const draft = { ...emptyRecreationDraft(), plan: {summary:'test',preserve:'timing',replace:'brand',shots:[{id:'a',start:0,end:1,prompt:'a',camera:'fixed',caption:'',observation:''},{id:'b',start:1,end:2,prompt:'b',camera:'fixed',caption:'',observation:''}]}, keyframes:{a:{mediaId:'first',signature:'old'},b:{mediaId:'second',signature:'other'}},result:{mediaId:'result',signature:'result'} }
  const original = structuredClone(draft)
  const revised = recreation.reviseRecreationShot(draft,'a','  广告牌换成咖啡品牌  ')
  assert.deepEqual(draft,original)
  assert.equal(revised.keyframes.a,undefined)
  assert.deepEqual(revised.keyframes.b,draft.keyframes.b)
  assert.equal(revised.previousKeyframes.a[0].mediaId,'first')
  assert.equal(revised.result,undefined)
  assert.equal(revised.plan.shots[0].previewNotes,'广告牌换成咖啡品牌')
  assert.notEqual(await recreationKeyframeSignature(draft,draft.plan.shots[0],'local'),await recreationKeyframeSignature(revised,revised.plan.shots[0],'local'))
  assert.equal(await recreationKeyframeSignature(draft,draft.plan.shots[1],'local'),await recreationKeyframeSignature(revised,revised.plan.shots[1],'local'))
  assert.match(recreation.recreationKeyframePrompt(revised,revised.plan.shots[0],true),/上一版预览画面/)
})

test('interrupted fifth preview is recovered from its own canvas artifacts without generating again', async () => {
  const shots=Array.from({length:5},(_,i)=>({id:`s${i}`,start:i,end:i+1,observation:'',camera:'fixed',prompt:`shot${i}`,caption:''}))
  const draft={...emptyRecreationDraft(),plan:{summary:'',preserve:'',replace:'',shots}}
  const signature=await recreationKeyframeSignature(draft,shots[4],'local')
  draft.keyframes.s4={mediaId:'',signature,submitted:true}
  const candidates=recovery.recreationMediaCandidates([
    {id:'wrong',data:{kind:'image',generationSourceNodeId:'another-task',fileName:'关键帧 5.png',imageMediaId:'wrong'}},
    {id:'found',data:{kind:'image',generationSourceNodeId:'owner',fileName:'关键帧 5.png',imageMediaId:'existing-fifth'}},
  ],'owner')
  assert.equal(candidates.length,1)
  const restored=await recovery.recoverRecreationMedia(draft,candidates,async id=>id==='existing-fifth','local')
  assert.equal(restored.keyframes.s4.mediaId,'existing-fifth')
  assert.equal(restored.keyframes.s4.signature,signature)
  assert.equal(restored.keyframes.s4.recoveredFromCanvas,true)
  assert.equal(draft.keyframes.s4.mediaId,'')
  const edited=recreation.reviseRecreationShot(restored,'s4','换掉广告牌')
  assert.equal(await recovery.recoverRecreationMedia(edited,candidates,async()=>true,'local'),edited)
  const mismatched=[{role:'keyframe',shotId:'s4',mediaId:'bad',nodeId:'bad',signature:'different'}]
  assert.equal(await recovery.recoverRecreationMedia(draft,mismatched,async()=>true,'local'),draft)
})
test('file picker cancellation never closes the parent recreation dialog', () => {
  const dialog={},fileInput={}
  assert.equal(recreation.isRecreationDialogCancel(fileInput,dialog),false)
  assert.equal(recreation.isRecreationDialogCancel(dialog,dialog),true)
})
test('file drop accepts one video plus brand images and rejects invalid batches before importing', () => {
  const video={name:'clip.mp4',type:'video/mp4',size:1000}, image={name:'brand.png',type:'image/png',size:500}
  assert.deepEqual(recreation.recreationFileSelection([video,image],0),{video,images:[image]})
  assert.equal(recreation.recreationFileSelection([{...video,type:''}],0).video.name,'clip.mp4')
  assert.throws(()=>recreation.recreationFileSelection([video,video],0),/1 段/)
  assert.equal(recreation.recreationFileSelection(Array(8).fill(image),0).images.length,8)
  assert.throws(()=>recreation.recreationFileSelection([image,image],7),/8 张/)
  assert.throws(()=>recreation.recreationFileSelection([{...video,size:201*1024*1024}],0),/200 MB/)
  assert.throws(()=>recreation.recreationFileSelection([{...image,size:9*1024*1024}],0),/8 MB/)
  assert.throws(()=>recreation.recreationFileSelection([{name:'note.txt',type:'text/plain',size:10}],0),/请拖入/)
})
const rawPlan = () => ({ summary: '开场钩子到产品收尾', preserve: '运镜与节奏', replace: '替换品牌产品', shots: [
  { start: 0, end: 2, observation: '杯子近景', camera: '推近', prompt: '展示品牌杯子', caption: '新品牌' },
  { start: 2, end: 6, observation: '产品展示', camera: '固定', prompt: '收在产品英雄镜头', caption: '' },
] })

test('reject malformed analysis and incomplete or overlapping timelines before production', () => {
  const plan = parseRecreationPlan(JSON.stringify(rawPlan()), 6)
  assert.equal(recreationPlanIssue(plan, 6), undefined)
  assert.throws(() => parseRecreationPlan('not json', 6), /有效镜头表/)
  for (const invalid of [null, {}, { shots: [] }, { shots: [null] }]) assert.throws(() => parseRecreationPlan(JSON.stringify(invalid), 6))
  for (const [start,end] of [[1,2], [-1,2], [0,0], [0,8]]) {
    const raw=rawPlan(); raw.shots[0]={...raw.shots[0],start,end}
    assert.throws(() => parseRecreationPlan(JSON.stringify(raw),6))
  }
  assert.match(recreationPlanIssue({ ...plan, shots: [{...plan.shots[0],end:3},plan.shots[1]] },6), /重叠/)
  assert.match(recreationPlanIssue({ ...plan, shots: [plan.shots[0]] },6), /完整覆盖/)
  assert.match(recreationPlanIssue({ ...plan, shots: [{...plan.shots[0],prompt:''},plan.shots[1]] },6), /提示词/)
  assert.match(recreationPlanIssue(plan,6,3), /拆分/)
})

test('split shots preserve duration and ordering and enforce review limits', () => {
  const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6)
  const shots=splitRecreationShot(plan.shots,plan.shots[1].id)
  assert.equal(shots.length,3)
  assert.deepEqual(shots.map(shot=>[shot.start,shot.end]),[[0,2],[2,4],[4,6]])
  assert.equal(new Set(shots.map(shot=>shot.id)).size,3)
  assert.equal(recreationPlanIssue({...plan,shots},6),undefined)
  assert.throws(()=>splitRecreationShot(Array.from({length:20},()=>plan.shots[0]),plan.shots[0].id),/20/)
})

test('sampling is bounded and covers the full timeline plus cut-adjacent frames', () => {
  for(const duration of [.05,1,15,60]) {
    const times=recreationFrameTimes(duration)
    assert.ok(times.length<=120 && times.length>=2)
    assert.equal(times[0],0)
    assert.ok(times.every(time=>time>=0 && time<duration))
  }
  for(const invalid of [0,-1,NaN,Infinity,61]) assert.throws(()=>recreationFrameTimes(invalid))
  const frames=Array.from({length:120},(_,i)=>({time:i/2,image:`frame-${i}`,change:i===57?100:0}))
  const chosen=selectRecreationFrames(frames)
  assert.ok(chosen.length<=24)
  assert.equal(chosen[0],frames[0]); assert.equal(chosen.at(-1),frames.at(-1))
  assert.ok(chosen.includes(frames[56]) && chosen.includes(frames[57]))
  assert.ok(chosen.every((frame,i)=>!i||frame.time>chosen[i-1].time))
})

test('duration requests respect discrete provider durations and trim short shots locally', () => {
  const profile={minSeconds:4,maxSeconds:10,durations:[10,4,6]}
  assert.equal(recreationRequestSeconds(1.5,profile),4)
  assert.equal(recreationRequestSeconds(4.1,profile),6)
  assert.throws(()=>recreationRequestSeconds(10.5,profile),/拆分/)
  assert.equal(recreationRequestSeconds(2.3,{minSeconds:2,maxSeconds:8}),3)
})

test('beginner flow follows source orientation and splits long shots without losing the timeline', () => {
  assert.equal(recreation.recreationSourceRatio(1080,1920),'9:16')
  assert.equal(recreation.recreationSourceRatio(1920,1080),'16:9')
  assert.equal(recreation.recreationSourceRatio(1024,1024),'1:1')
  assert.equal(recreation.recreationSourceRatio(2560,1024),'5:2')
  const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6)
  const fitted=recreation.fitRecreationPlan(plan,2)
  assert.equal(fitted.shots.length,3)
  assert.equal(recreationPlanIssue(fitted,6,2),undefined)
  assert.equal(fitted.shots.reduce((sum,shot)=>sum+shot.end-shot.start,0),6)
  assert.equal(new Set(fitted.shots.map(shot=>shot.id)).size,3)
  assert.equal(fitted.shots[0].prompt,plan.shots[0].prompt)
  assert.throws(()=>recreation.fitRecreationPlan(plan,.1),/20 段/)
})

test('visual cache invalidates brand, source, model and prompt changes but preserves caption-only work', async () => {
  const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6)
  const draft={...emptyRecreationDraft(),source:{mediaId:'source-1',name:'source.mp4'},plan,brief:'咖啡广告',brandImages:['brand-1'],imageModelKey:'image-1'}
  const shot=plan.shots[0], base='https://example.test/v1'
  const signature=await recreationKeyframeSignature(draft,shot,base)
  assert.equal(signature,await recreationKeyframeSignature({...draft,captions:true,audio:false}, {...shot,caption:'新文案'},base))
  for(const changed of [{...draft,brief:'香水广告'},{...draft,brandImages:['brand-2']},{...draft,source:{mediaId:'source-2',name:'source.mp4'}},{...draft,imageModelKey:'image-2'}]) assert.notEqual(signature,await recreationKeyframeSignature(changed,shot,base))
  assert.notEqual(signature,await recreationKeyframeSignature(draft,{...shot,prompt:'新的产品'},base))
  assert.notEqual(signature,await recreationKeyframeSignature(draft,shot,'https://other.test/v1'))
})

test('agent routes explicit making requests while leaving questions and analysis in chat', () => {
  for(const text of ['帮我复刻这个视频，换成我的咖啡品牌','请把这段原片复刻成品牌广告','开始视频复刻']) assert.equal(requestsVideoRecreation(text),true,text)
  for(const text of ['视频复刻怎么用？','能不能复刻这个视频？','先不要复刻视频，只分析','帮我分析视频复刻的方案','请只拆解视频，不复刻']) assert.equal(requestsVideoRecreation(text),false,text)
})

test('recreation skill validates and declares a real source video port', async () => {
  const schema=await import(data((await compile('./skills/manifestSchema.ts')).replace("'zod'",JSON.stringify(import.meta.resolve('zod')))))
  const {VIDEO_RECREATION_SKILL}=await import(data(await compile('./skills/manifests/official/videoRecreation.ts')))
  const skill=schema.parseSkillManifest(VIDEO_RECREATION_SKILL)
  assert.equal(skill.kind,'video'); assert.equal(skill.execution,'configured')
  assert.ok(skill.inputs.some(port=>port.type==='video' && port.required))
  assert.ok(skill.capability.supportedModes.includes('video_recreation'))
})

test('history merges canvas and durable checkpoints while retaining the latest paid-task state',()=>{
 const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6), first=plan.shots[0].id
 const draft={...emptyRecreationDraft(),source:{mediaId:'original',name:'source.mp4'},brief:'替换产品',plan,keyframes:{[first]:{mediaId:'ready-frame',signature:'s'}}}
 const old={projectId:'project',canvasId:'canvas',canvasName:'画布一',nodeId:'task',title:'旧记录',updatedAt:'2026-12-01T00:00:00Z',draft}
 const current={...old,title:'新记录',updatedAt:'2026-12-04T00:00:00Z',draft:{...draft,generationMode:undefined,clips:{[first]:{mediaId:'',signature:'v',taskId:'paid-123'}}}}
 const merged=recreation.mergeRecreationTaskRecords([current,old,{...old,nodeId:'empty',draft:emptyRecreationDraft()}])
 assert.equal(merged.length,1);assert.equal(merged[0].title,'新记录');assert.equal(merged[0].draft.clips[first].taskId,'paid-123')
 const summary=recreation.recreationTaskSummary(merged[0]);assert.equal(summary.status,'pending');assert.equal(summary.keyframes,1);assert.equal(summary.clips,0);assert.equal(summary.sourceName,'source.mp4')
 assert.equal(recreation.recreationResumeStage(merged[0].draft),'frames')
 assert.equal(recreation.recreationResumeStage({...draft,keyframes:{}}),'shots')
 const frames=Object.fromEntries(plan.shots.map(shot=>[shot.id,{mediaId:`frame-${shot.id}`,signature:'s'}]))
 assert.equal(recreation.recreationResumeStage({...draft,keyframes:frames}),'frames')
 assert.equal(recreation.recreationResumeStage({...draft,keyframes:frames,result:{mediaId:'finished',signature:'r'}}),'result')
 assert.equal(recreation.recreationTaskSummary({...current,draft:{...draft,result:{mediaId:'finished',signature:'r'}}}).status,'completed')
})

test('whole recreation requires exact supported duration and a complete-video reference instead of splitting', () => {
 const profile={minSeconds:4,maxSeconds:15,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1,editing:true}
 const draft={...emptyRecreationDraft(),metadata:{seconds:12,width:1920,height:1080},plan:parseRecreationPlan(JSON.stringify({summary:'',preserve:'动作',replace:'产品',shots:[{start:0,end:12,prompt:'完整动作'}]}),12)}
 assert.equal(whole.recreationWholeSeconds(12),12)
 assert.equal(whole.recreationWholeSeconds(12.097),12)
 assert.equal(whole.recreationWholeSeconds(12.4),12)
 assert.equal(whole.recreationWholeSeconds(6.687),7)
 assert.equal(whole.recreationWholeIssue(draft,profile),undefined)
 assert.match(whole.recreationWholeIssue(draft,{...profile,maxSeconds:10}),/不能一次生成 12 秒/)
 assert.match(whole.recreationWholeIssue(draft,{...profile,durations:[5,10,15]}),/不能一次生成 12 秒/)
 assert.match(whole.recreationWholeIssue(draft,{...profile,videos:0}),/完整视频参考/)
 assert.match(whole.recreationWholeIssue(draft,profile,{seconds:[3,10]}),/输入样片/)
 assert.equal(draft.plan.shots.length,1)
 assert.equal(whole.recreationWholeDurationIssue(12.03,12),undefined)
 assert.match(whole.recreationWholeDurationIssue(10,12),/视频已取回并保存.*核对结尾/)
})

test('a saved 6.38 second edit of a 6.687 second source is reviewable, not pending retrieval', () => {
 const draft={...emptyRecreationDraft(),metadata:{seconds:6.687007,width:1280,height:720},wholeVideo:{mediaId:'saved-video',signature:'paid',submitted:true,taskId:'original-paid-task',seconds:7,outputSeconds:6.38}}
 const summary=recreation.recreationTaskSummary({projectId:'p',canvasId:'c',nodeId:'n',canvasName:'c',title:'n',updatedAt:'2026-12-09',draft})
 assert.equal(summary.status,'review');assert.equal(summary.whole.pending,false)
 assert.equal(recreation.recreationResumeStage(draft),'result')
 const warning=whole.recreationWholeDurationIssue(6.38,6.687007)
 assert.match(warning,/实际时长 6.38 秒，参考时长 6.69 秒/)
 for(const wrong of ['失败','重新生成','不合格','6.687007'])assert.ok(!warning.includes(wrong))
 assert.equal(whole.recreationWholeDurationIssue(6.68,6.687007),undefined)
 assert.match(whole.recreationWholeDurationIssue(2,6.687007),/核对结尾/)
})

test('whole request includes the full timeline and approved visual corrections in a single signature', async () => {
 const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6)
 const draft={...emptyRecreationDraft(),referenceMode:'storyboard',metadata:{seconds:6,width:1280,height:720},brief:'换成我的咖啡产品',plan,keyframes:Object.fromEntries(plan.shots.map(shot=>[shot.id,{mediaId:shot.id,signature:shot.id}]))}
 draft.plan.shots[1].previewNotes='广告牌换成咖啡'
 const prompt=whole.recreationWholePrompt(draft,6)
 assert.match(prompt,/一条完整的 6 秒/)
 assert.match(prompt,/广告牌换成咖啡/)
 assert.match(prompt,/不得.*分别输出片段/)
 assert.match(prompt,/"start":0/)
 assert.match(prompt,/"end":6/)
 const sig=await whole.recreationWholeSignature(draft,'local')
 assert.notEqual(sig,await whole.recreationWholeSignature({...draft,audio:false},'local'))
 assert.notEqual(sig,await whole.recreationWholeSignature({...draft,wholeRevision:1},'local'))
 const pending={...draft,wholeVideo:{mediaId:'',signature:sig,seconds:6,taskId:'whole-paid'},clips:{old:{mediaId:'legacy',signature:'old'}}}
 const summary=recreation.recreationTaskSummary({projectId:'p',canvasId:'c',nodeId:'n',canvasName:'c',title:'n',updatedAt:'2026-12-07',draft:pending})
 assert.equal(summary.status,'pending');assert.equal(summary.whole.seconds,6);assert.equal(summary.whole.pending,true)
 const repaired=await recovery.recoverRecreationMedia(pending,[{role:'result',signature:sig,mediaId:'whole-returned',nodeId:'whole-node'}],async id=>id==='whole-returned','local')
 assert.equal(repaired.wholeVideo.mediaId,'whole-returned')
 assert.equal(repaired.result,undefined)
})

test('custom duration retimes the entire timeline and invalidates video work without invalidating approved images', async () => {
 const plan=parseRecreationPlan(JSON.stringify({summary:'',preserve:'',replace:'',shots:[{start:0,end:3,prompt:'开场'},{start:3,end:9,prompt:'主体'},{start:9,end:15,prompt:'结尾'}]}),15)
 const draft={...emptyRecreationDraft(),referenceMode:'storyboard',metadata:{seconds:15,width:1920,height:1080},plan}
 const changed={...draft,durationMode:'custom',durationSeconds:10}
 assert.equal(whole.recreationOutputSeconds(draft),15)
 assert.equal(whole.recreationOutputSeconds(changed),10)
 assert.deepEqual(plan.shots.map(shot=>[whole.recreationOutputTime(changed,shot.start),whole.recreationOutputTime(changed,shot.end)]),[[0,2],[2,6],[6,10]])
 const prompt=whole.recreationWholePrompt(changed,10)
 assert.match(prompt,/原片长 15 秒，用户要求成片 10 秒/)
 assert.match(prompt,/"start":6,"end":10/)
 assert.match(prompt,/不要简单截掉后半部分/)
 assert.notEqual(await whole.recreationWholeSignature(draft,'local'),await whole.recreationWholeSignature(changed,'local'))
 assert.equal(await recreationKeyframeSignature(draft,plan.shots[0],'local'),await recreationKeyframeSignature(changed,plan.shots[0],'local'))
 assert.throws(()=>whole.recreationOutputSeconds({...changed,durationSeconds:10.5}),/整数/)
 assert.throws(()=>whole.recreationOutputSeconds({...changed,durationSeconds:0}),/整数/)
 assert.match(whole.recreationWholeIssue({...changed,durationSeconds:20},{minSeconds:4,maxSeconds:15,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1,editing:true}),/不能一次生成 20 秒/)
 assert.equal(whole.recreationWholeIssue(changed,{minSeconds:4,maxSeconds:15,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1,editing:true}),undefined)
})

test('storyboard references fit provider image aspect and dimension constraints for every supported frame count', () => {
 for(let count=1;count<=20;count++){
  const layout=whole.recreationStoryboardLayout(count)
  assert.ok(layout.columns*layout.rows>=count)
  assert.ok(layout.width/layout.height>=.4 && layout.width/layout.height<=2.5,`unsupported board ratio with ${count} frames`)
  assert.ok(Math.min(layout.width,layout.height)>=300)
  assert.ok(Math.max(layout.width,layout.height)<=6000)
 }
})

test('custom output duration and provider input duration are validated separately with an actionable explanation', () => {
 const draft={...emptyRecreationDraft(),metadata:{seconds:12.1,width:1280,height:720},durationMode:'custom',durationSeconds:10}
 const profile={minSeconds:2,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1,editing:true}
 const issue=whole.recreationWholeIssue(draft,profile,{seconds:[3,10]})
 assert.match(issue,/成片时长已设为 10 秒/)
 assert.match(issue,/原片为 12.10 秒/)
 assert.match(issue,/调整成片秒数不会缩短样片/)
 assert.equal(whole.recreationWholeIssue(draft,profile,{seconds:[2,15]}),undefined)
 assert.equal(draft.durationSeconds,10)
})

test('canvas picker includes stored media without mounted URLs and preserves selected-node priority', () => {
 const assets=canvasAssets.recreationCanvasAssets([
  {id:'stored-image',data:{kind:'image',title:'产品',imageMediaId:'image-id'}},
  {id:'stored-video',data:{kind:'video',fileName:'样片.mp4',videoMediaId:'video-id',mediaSourceUrl:'https://example.com/source.mp4'}},
  {id:'upload',data:{kind:'upload',title:'人物',imageUrl:'data:image/png;base64,test'}},
  {id:'empty-video',data:{kind:'video',title:'未生成'}},
  {id:'text',data:{kind:'text',title:'方案'}},
 ],['stored-video'])
 assert.deepEqual(assets.map(asset=>asset.nodeId),['stored-video','stored-image','upload'])
 assert.equal(assets[0].mediaId,'video-id')
 assert.equal(assets[0].publicUrl,'https://example.com/source.mp4')
 assert.equal(assets[1].kind,'image')
 assert.equal(assets[1].url,undefined)
})

test('recreation canvas keeps the plan and exact prompt-to-result links with stable versions and no credentials', () => {
 const request={prompt:'实际提交：红色产品，逆光近景',modelKey:'connection::image-model',modelName:'图像模型 · 连接',ratio:'16:9',resolution:'1K',start:0,end:3,submittedAt:'2026-12-07T00:00:00Z',provenance:'submitted',references:[{kind:'video',name:'原片',nodeId:'source'},{kind:'image',name:'产品',nodeId:'brand'}]}
 const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6),first=plan.shots[0].id
 const draft={...emptyRecreationDraft(),source:{nodeId:'source',mediaId:'original',name:'样片.mp4'},metadata:{seconds:6,width:1280,height:720},brandNodeIds:['brand'],plan,keyframes:{[first]:{mediaId:'frame',nodeId:'image',signature:'sig',request}},updatedAt:'2026-12-07T00:00:00Z'}
 const session={id:'owner',position:{x:0,y:0},origin:{projectId:'project',canvasId:'canvas'},initial:draft}
 const source={id:'source',position:{x:-500,y:0},data:{kind:'video',title:'样片',body:'',videoMediaId:'original'}}
 const brand={id:'brand',position:{x:-500,y:350},data:{kind:'image',title:'产品',body:'',imageMediaId:'brand'}}
 const foreign={id:'foreign',position:{x:2000,y:0},data:{kind:'image',title:'其他任务',body:'不修改',imageMediaId:'frame',generationSourceNodeId:'another-owner'}}
 const asset={id:'image',type:'disy',position:{x:0,y:0},style:{width:340,height:280},data:{kind:'image',title:'关键帧1',body:'',imageMediaId:'frame',generationSourceNodeId:'owner',videoRecreationAsset:{role:'keyframe',index:0,shotId:first,taskNodeId:'owner',signature:'sig',request:{...request,apiKey:'DO_NOT_STORE',settings:{apiKey:'DO_NOT_STORE'}}}}}
 const manual={id:'manual',source:'brand',target:'foreign'}
 const next=recreationGraph.reconcileRecreationGraph({nodes:[source,brand,foreign],edges:[manual]},session,draft,asset)
 const prompt=next.nodes.find(node=>node.id==='recreation-prompt-image'),output=next.nodes.find(node=>node.id==='image')
 assert.match(next.nodes.find(node=>node.id==='owner').data.body,/参考原片：样片.mp4/)
 assert.match(prompt.data.body,/实际生成提示词/);assert.match(prompt.data.body,/实际提交：红色产品，逆光近景/)
 assert.equal(output.data.creationRequest.resolvedPrompt,request.prompt)
 assert.equal(output.data.creationRequest.model.id,'image-model')
 assert.equal(output.data.body,request.prompt)
 for(const [from,to] of [['source','owner'],['brand','owner'],['owner',prompt.id],[prompt.id,'image'],['brand',prompt.id]]) assert.ok(next.edges.some(edge=>edge.source===from&&edge.target===to))
 assert.deepEqual(next.nodes.find(node=>node.id==='foreign'),foreign)
 assert.ok(!JSON.stringify(next).includes('DO_NOT_STORE'))
 assert.deepEqual(recreationGraph.reconcileRecreationGraph(next,session,draft),next)
 const moved={...next,nodes:next.nodes.map(node=>node.id===prompt.id?{...node,position:{x:222,y:444},data:{...node.data,body:'用户手动记录'}}:node)}
 const changed={...draft,plan:{...plan,shots:plan.shots.map(shot=>({...shot,prompt:'后来改了方案'}))}}
 const restored=recreationGraph.reconcileRecreationGraph(moved,session,changed)
 assert.deepEqual(restored.nodes.find(node=>node.id===prompt.id).position,{x:222,y:444})
 assert.equal(restored.nodes.find(node=>node.id===prompt.id).data.body,'用户手动记录')
 assert.equal(restored.nodes.find(node=>node.id==='image').data.creationRequest.resolvedPrompt,request.prompt)
 const second={...asset,id:'image-v2',data:{...asset.data,imageMediaId:'frame-v2',videoRecreationAsset:{...asset.data.videoRecreationAsset,signature:'sig-v2',request:{...request,prompt:'第二次提交：蓝色产品'}}}}
 const versioned=recreationGraph.reconcileRecreationGraph(restored,session,changed,second)
 assert.ok(versioned.nodes.some(node=>node.id==='recreation-prompt-image-v2'))
 assert.equal(versioned.nodes.find(node=>node.id==='image').data.creationRequest.resolvedPrompt,request.prompt)
 const deleted={nodes:versioned.nodes.filter(node=>node.id!=='owner'&&node.id!==prompt.id),edges:versioned.edges.filter(edge=>edge.source!=='owner'&&edge.target!==prompt.id)}
 const repaired=recreationGraph.reconcileRecreationGraph(deleted,session,changed)
 assert.ok(repaired.nodes.some(node=>node.id==='owner'))
 assert.ok(repaired.nodes.some(node=>node.id===prompt.id))
 assert.equal(repaired.nodes.filter(node=>node.data.imageMediaId==='frame'&&node.id!=='foreign').length,1)
})

test('legacy recreation assets get readable plan records without pretending they are exact historical requests', () => {
 const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6)
 const draft={...emptyRecreationDraft(),plan,metadata:{seconds:6,width:1280,height:720}}
 const session={id:'owner',position:{x:0,y:0},origin:{projectId:'p',canvasId:'c'},initial:draft}
 const legacy={id:'legacy-image',position:{x:900,y:0},data:{kind:'image',title:'视频复刻 · 关键帧 1',body:'',fileName:'关键帧 1.png',generationSourceNodeId:'owner',imageMediaId:'old-frame'}}
 const next=recreationGraph.reconcileRecreationGraph({nodes:[legacy],edges:[{id:'owner-legacy-image',source:'owner',target:'legacy-image'}]},session,draft)
 assert.match(next.nodes.find(node=>node.id==='recreation-prompt-legacy-image').data.body,/原始请求未记录/)
 assert.equal(next.nodes.find(node=>node.id==='legacy-image').data.creationRequest,undefined)
 assert.ok(!next.edges.some(edge=>edge.id==='owner-legacy-image'))
 assert.ok(next.edges.some(edge=>edge.source==='recreation-prompt-legacy-image'&&edge.target==='legacy-image'))
})

test('recreation nodes form a stable group with ordered, non-overlapping prompt/result rows', () => {
 const plan=parseRecreationPlan(JSON.stringify(rawPlan()),6),draft={...emptyRecreationDraft(),plan,metadata:{seconds:6,width:1280,height:720}}
 const session={id:'task',position:{x:300,y:200},origin:{projectId:'p',canvasId:'c'},initial:draft}
 const assets=plan.shots.map((shot,index)=>({id:`frame-${index}`,position:{x:900+index*900,y:index*100},style:{width:340,height:280},data:{kind:'image',title:'关键帧',body:'',imageMediaId:`media-${index}`,generationSourceNodeId:'task',videoRecreationAsset:{role:'keyframe',index,shotId:shot.id,taskNodeId:'task',signature:`sig-${index}`}}}))
 const input={id:'external-source',position:{x:-400,y:100},data:{kind:'video',title:'原片',body:'',videoMediaId:'original'}}
 const foreign={id:'other-task',position:{x:3000,y:2000},data:{kind:'text',title:'其他内容',body:''}}
 const next=recreationGraph.reconcileRecreationGraph({nodes:[input,foreign,...assets],edges:[]},session,draft)
 const group=next.nodes.find(node=>node.data.videoRecreationGroup?.taskNodeId==='task')
 assert.ok(group);assert.equal(next.nodes[0].id,group.id)
 assert.equal(next.nodes.find(node=>node.id==='external-source').parentId,undefined)
 assert.deepEqual(next.nodes.find(node=>node.id==='other-task'),foreign)
 for(const asset of assets){
  const media=next.nodes.find(node=>node.id===asset.id),prompt=next.nodes.find(node=>node.id===`recreation-prompt-${asset.id}`)
  assert.equal(media.parentId,group.id);assert.equal(prompt.parentId,group.id)
  assert.equal(media.position.y,prompt.position.y)
  assert.ok(media.position.x>=prompt.position.x+prompt.style.width+40)
 }
 const children=next.nodes.filter(node=>node.parentId===group.id)
 for(const a of children)for(const b of children){if(a.id===b.id)continue;assert.ok(a.position.x+a.style.width<=b.position.x||b.position.x+b.style.width<=a.position.x||a.position.y+a.style.height<=b.position.y||b.position.y+b.style.height<=a.position.y)}
 assert.deepEqual(recreationGraph.reconcileRecreationGraph(next,session,draft),next)
 const owner=next.nodes.find(node=>node.id==='task'),absolute=layouts.recreationAbsolutePosition(next.nodes,owner)
 assert.deepEqual(absolute,{x:group.position.x+owner.position.x,y:group.position.y+owner.position.y})
})

test('recreation sessions are isolated by both project and canvas while background sessions stay retained', () => {
 const a={id:'A1',origin:{projectId:'A',canvasId:'one'}},a2={id:'A2',origin:{projectId:'A',canvasId:'two'}},b={id:'B1',origin:{projectId:'B',canvasId:'one'}}
 let sessions=scopes.storeRecreationSession([],a)
 assert.equal(scopes.currentRecreationSession(sessions,a2.origin),null)
 assert.equal(scopes.currentRecreationSession(sessions,b.origin),null)
 sessions=scopes.storeRecreationSession(scopes.storeRecreationSession(sessions,a2),b)
 assert.equal(scopes.currentRecreationSession(sessions,a.origin).id,'A1')
 assert.equal(scopes.currentRecreationSession(sessions,b.origin).id,'B1')
 assert.notEqual(scopes.recreationScopeKey(a.origin),scopes.recreationScopeKey(b.origin))
 sessions=scopes.storeRecreationSession(sessions,{...a,id:'new-A1'})
 assert.equal(sessions.length,3)
 assert.equal(scopes.currentRecreationSession(sessions,a.origin).id,'new-A1')
 assert.equal(scopes.currentRecreationSession(sessions,b.origin).id,'B1')
})

test('approved unified preview constrains final appearance, contributes to capacity and invalidates new requests',async()=>{
 const draft={...emptyRecreationDraft(),brandImages:['identity'],metadata:{seconds:6,width:1280,height:720},plan:parseRecreationPlan(JSON.stringify({...rawPlan(),subjects:[{source:'原主角',target:'图片1角色',identity:'保持外观',referenceImages:[1]}]}),6,1),reviewPreview:{mediaId:'approved',signature:'look-v1'}}
 const profile={minSeconds:4,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:2,videos:1,editing:true}
 assert.equal(whole.recreationWholeIssue(draft,profile),undefined)
 assert.match(whole.recreationWholeIssue(draft,{...profile,maxImages:1}),/无法同时接收/)
 assert.match(whole.recreationWholePrompt(draft,6),/@image2 是已确认的替换效果预览/)
 assert.match(whole.recreationWholePrompt(draft,6),/保留原视频连续.*运动.*镜头、剪辑/)
 assert.notEqual(await whole.recreationWholeSignature(draft,'provider'),await whole.recreationWholeSignature({...draft,reviewPreview:{...draft.reviewPreview,signature:'look-v2'}},'provider'))
})

test('vendor-neutral plans tolerate prose, fences, wrappers and numeric timecodes', () => {
 const raw={...rawPlan(),summary:'车辆上的 {巴士} 标识',shots:[{start:'00:00',end:'00:06.000',prompt:'只替换巴士',observation:'车辆驶过'}]},json=JSON.stringify(raw)
 for(const text of [json,'以下是拆解结果：'+json+'以上为方案。','```json\n'+json+'\n```','分析如下：\n```JSON\n'+json+'\n```\n请确认主体。',JSON.stringify({result:{plan:raw}})]) {
  const plan=parseRecreationPlan(text,6);assert.equal(plan.shots.length,1);assert.equal(plan.shots[0].end,6);assert.equal(plan.summary,raw.summary)
 }
 assert.throws(()=>parseRecreationPlan(json.slice(0,-10),6),/有效镜头表/)
})
test('fractional sources round automatically and output settings preserve current and legacy previews', async () => {
 const draft={...emptyRecreationDraft(),metadata:{seconds:6.687,width:1280,height:720},source:{mediaId:'source'},plan:parseRecreationPlan(JSON.stringify({...rawPlan(),shots:[{start:0,end:6.687,prompt:'替换巴士'}]}),6.687)}
 const profile={minSeconds:4,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1,editing:true,inheritsSource:true}
 assert.equal(whole.recreationOutputSeconds(draft),7);assert.equal(whole.recreationWholeIssue(draft,profile),undefined)
 const signature=await recreation.recreationReviewSignature(draft,'old-provider'),saved={...draft,reviewPreview:{mediaId:'preview',signature}}
 assert.equal(await recreation.recreationReviewMatches({...saved,ratio:'4:3',resolution:'1080p',imageModelKey:'another',videoModelKey:'other',audio:false},'new-provider'),true)
 assert.equal(await recreation.recreationReviewMatches({...saved,reviewNotes:'改为红色'}),false)
 const legacy=await recreation.recreationSignature({source:draft.source,brief:draft.brief,brand:draft.brandImages,plan:draft.plan,ratio:'16:9',model:draft.imageModelKey,baseUrl:'provider',notes:draft.reviewNotes,revision:0})
 assert.equal(await recreation.recreationReviewMatches({...saved,ratio:'4:3',reviewPreview:{mediaId:'old-preview',signature:legacy}},'provider'),true)
})

test('video model sound is the default and Seed Audio requires an explicit user choice',()=>{const base=emptyRecreationDraft();assert.equal(recreation.recreationUsesSeedAudio(base),false);assert.equal(recreation.recreationUsesSeedAudio({...base,audioModelKey:'already-saved-seed-key'}),false);assert.equal(recreation.recreationUsesSeedAudio({...base,audioMode:'seed'}),true);assert.equal(recreation.recreationUsesSeedAudio({...base,audioMode:'seed',audio:false}),false)})
