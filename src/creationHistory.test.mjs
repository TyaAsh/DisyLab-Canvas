import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

async function moduleFor(name) {
  const source = await readFile(new URL(name, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}
const { creationRequest, appendTextVersion, assetBriefGuide, assetBriefReferenceGuide, runCandidateQueue } = await moduleFor('./creationHistory.ts')
const { deliveryZip, deliveryName } = await moduleFor('./deliveryZip.ts')
const { readDocumentReference } = await moduleFor('./documentReference.ts')
const input = () => ({ kind: 'text', prompt: '原始提示', resolvedPrompt: '原始提示 + 参考文本', model: { id: 'model-a', name: 'A', connectionId: 'connection-a', connectionName: 'Test', apiKey: 'secret-value' }, origin: { projectId: 'p1', canvasId: 'c1', nodeId: 'n1' }, parameters: { count: 1, apiKey: 'secret-value', accessToken: 'secret' }, references: [{ kind: 'text', name: '规范', text: '保留原配色', authorization: 'secret' }] })

test('receipts detach from mutable inputs and exclude connection credentials', () => {
  const original = input(), receipt = creationRequest(original)
  original.model.name = 'changed'; original.references[0].text = 'changed'; original.parameters.count = 9
  assert.equal(receipt.model.name, 'A'); assert.equal(receipt.references[0].text, '保留原配色'); assert.equal(receipt.parameters.count, 1)
  assert.equal(JSON.stringify(receipt).includes('secret'), false)
  const restored = JSON.parse(JSON.stringify(receipt))
  assert.deepEqual(restored.model, receipt.model); assert.equal(restored.references[0].text, receipt.references[0].text); assert.equal(restored.origin.canvasId, 'c1')
})
test('first generation preserves legacy text, then manual edits survive later generations', () => {
  const first = appendTextVersion({ body: '旧正文' }, '新结果', creationRequest(input()))
  assert.deepEqual(first.textVersions.map(version => version.text), ['旧正文', '新结果'])
  const next = appendTextVersion({ ...first, body: '手工修改后的正文' }, '再次生成', creationRequest(input()))
  assert.deepEqual(next.textVersions.map(version => version.text), ['旧正文', '新结果', '手工修改后的正文', '再次生成'])
  assert.equal(first.textVersions.length, 2)
  assert.equal(next.activeTextVersionId, next.textVersions.at(-1).id)
})
test('blank new text node does not create a spurious old version', () => {
  assert.equal(appendTextVersion({ body: '' }, 'result', creationRequest(input())).textVersions.length, 1)
})
test('independent candidate failures do not repeat successes or stop unrelated candidates', async () => {
  const calls = []
  const result = await runCandidateQueue(['a', 'b', 'c'], async item => { calls.push(item); if (item === 'b') throw new Error('only B fails') }, new AbortController().signal)
  assert.deepEqual(calls.sort(), ['a', 'b', 'c']); assert.equal(result.failures.length, 1); assert.equal(result.failures[0].index, 1)
})
test('candidate concurrency stays bounded at two, including an excessive caller limit', async () => {
  let active = 0, peak = 0
  await runCandidateQueue([1, 2, 3, 4], async () => { active++; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, 5)); active-- }, new AbortController().signal, 99)
  assert.equal(peak, 2)
})
test('stop prevents unsubmitted candidates and never performs an automatic retry', async () => {
  const controller = new AbortController(), calls = []
  const result = await runCandidateQueue([1, 2, 3, 4], async item => { calls.push(item); controller.abort() }, controller.signal)
  assert.deepEqual(calls, [1]); assert.equal(result.cancelled, true)
  const alreadyStopped = await runCandidateQueue([1], async () => assert.fail('must not submit'), controller.signal)
  assert.equal(alreadyStopped.started, 0)
})
test('asset constraints only include explicitly supplied requirements', () => {
  assert.equal(assetBriefGuide(undefined), '')
  assert.equal(assetBriefGuide({ preserve: ' 衣服 ', editable: ' 背景 ', category: 'character', purpose: 'subject' }), '素材类型：角色\n参考用途：主体外观\n必须保留：衣服\n允许修改：背景')
})

test('asset guidelines follow selected media only, prefer the explicit node and do not leak other assets', () => {
  const brief = { category: 'product', purpose: 'subject', preserve: '标志', editable: '背景' }
  const sources = [{ nodeId: 'selected', name: 'Product', mediaId: 'shared', brief }, { nodeId: 'unselected', name: 'Other', mediaId: 'other', brief: { ...brief, preserve: 'must not leak' } }, { nodeId: 'duplicate', name: 'Duplicate', mediaId: 'shared', brief: { ...brief, preserve: 'explicit identity' } }]
  assert.equal(assetBriefReferenceGuide([], sources), '')
  const guide = assetBriefReferenceGuide([{ nodeId: 'duplicate', mediaId: 'shared' }, { nodeId: 'duplicate' }], sources)
  assert.ok(guide.includes('explicit identity')); assert.ok(!guide.includes('must not leak')); assert.equal(guide.split('素材 Duplicate').length, 2)
  assert.ok(assetBriefReferenceGuide([{ mediaId: 'shared', name: '首帧' }], sources).includes('素材 首帧：'))
  assert.equal(assetBriefReferenceGuide([{ nodeId: 'missing', mediaId: 'shared' }], sources), '')
})
test('ZIP delivers UTF-8 filenames and original bytes with known CRC32', async () => {
  const blob = await deliveryZip([{ name: '中文.txt', blob: new Blob(['123456789']) }])
  const bytes = new Uint8Array(await blob.arrayBuffer()), view = new DataView(bytes.buffer)
  assert.equal(blob.type, 'application/zip')
  assert.equal(view.getUint32(14, true), 0xcbf43926)
  assert.equal(view.getUint16(6, true), 0x800)
  const nameLength = view.getUint16(26, true)
  assert.equal(new TextDecoder().decode(bytes.slice(30, 30 + nameLength)), '中文.txt')
  assert.equal(new TextDecoder().decode(bytes.slice(30 + nameLength, 39 + nameLength)), '123456789')
  assert.equal(view.getUint16(bytes.length - 14, true), 1)
})
test('ZIP refuses names that collide after sanitization and neutralizes path traversal', async () => {
  assert.equal(deliveryName('a'.repeat(200) + '.mp4').endsWith('.mp4'), true)
  assert.equal(deliveryName('../a/b.txt'), '-a-b.txt')
  await assert.rejects(deliveryZip([{ name: 'a/b.txt', blob: new Blob(['a']) }, { name: 'a\\b.txt', blob: new Blob(['b']) }]), /重名/)
})

const { changeStoryboardShot, moveStoryboardShot, removeStoryboardShot, insertStoryboardShotAfter, isStoryboardMedia, storyboardShotFromMedia, storyboardVideoNodeId } = await moduleFor('./storyboardModel.ts')

test('continuation inserts after the chosen shot without modifying its lock, prompt or result binding',()=>{
  const first={id:'one',nodeId:'original',sourceKind:'image',videoNodeId:'rendered',locked:true,prompt:'keep original',seconds:5,title:'一'}
  const second={id:'two',nodeId:'later',sourceKind:'video',locked:false,prompt:'later',seconds:4,title:'二'}
  const next={id:'next',nodeId:'continued',sourceKind:'video',locked:false,prompt:'continue',seconds:4,title:'续拍'}
  const board={title:'board',shots:[first,second]}
  const result=insertStoryboardShotAfter(board,'one',next)
  assert.deepEqual(result.shots.map(x=>x.id),['one','next','two'])
  assert.equal(result.shots[0],first);assert.equal(board.shots.length,2)
  assert.equal(insertStoryboardShotAfter(result,'one',next),result)
  assert.throws(()=>insertStoryboardShotAfter(board,'missing',next),/原镜头已不在/)
})

test('existing images and videos enter storyboards without regenerating or modifying their sources',()=>{
  const image={id:'image-result',data:{kind:'image',title:'产品图',body:'original image prompt',imageUrl:'blob:existing-image'}}
  const uploaded={id:'uploaded',data:{kind:'upload',title:'参考',body:'',imageMediaId:'durable-image'}}
  const video={id:'existing-video',data:{kind:'video',title:'成片',body:'video prompt',videoDuration:6}}
  assert.equal(isStoryboardMedia(image),true);assert.equal(isStoryboardMedia(uploaded),true)
  assert.equal(isStoryboardMedia({id:'text',data:{kind:'text',title:'文字',body:''}}),false)
  assert.equal(isStoryboardMedia({id:'empty-image',data:{kind:'image',title:'空图',body:''}}),false)
  const shot=storyboardShotFromMedia(image)
  assert.equal(shot.nodeId,image.id);assert.equal(shot.sourceKind,'image');assert.equal(storyboardVideoNodeId(shot),undefined)
  const prepared={...shot,videoNodeId:'derived-video'}
  assert.equal(storyboardVideoNodeId(prepared),'derived-video');assert.equal(prepared.nodeId,'image-result')
  assert.equal(image.data.body,'original image prompt');assert.equal(image.data.imageUrl,'blob:existing-image')
  assert.equal(storyboardVideoNodeId(storyboardShotFromMedia(video)),'existing-video')
  assert.equal(storyboardVideoNodeId({nodeId:'legacy-video'}),'legacy-video')
})
test('storyboard edits preserve stable node bindings and lock generated shots against changes', () => {
  const board = { title: 'Film', shots: [{ id: 's1', nodeId: 'video-1', title: 'Shot 1', prompt: 'original', seconds: 4, locked: false }] }
  const edited = changeStoryboardShot(board, 's1', { prompt: 'revised', seconds: 6 })
  assert.equal(edited.shots[0].nodeId, 'video-1'); assert.equal(board.shots[0].prompt, 'original')
  const locked = changeStoryboardShot(edited, 's1', { locked: true })
  assert.throws(() => changeStoryboardShot(locked, 's1', { prompt: 'overwrite' }), /解锁/)
  assert.throws(() => removeStoryboardShot(locked, 's1'), /解锁/)
  assert.equal(changeStoryboardShot(locked, 's1', { locked: false }).shots[0].locked, false)
  assert.throws(() => changeStoryboardShot(board, 's1', { seconds: NaN }), /时长/)
})
test('storyboard order changes do not reorder or mutate underlying node IDs', () => {
  const board = { title: 'Film', shots: [{ id: 's1', nodeId: 'n1' }, { id: 's2', nodeId: 'n2' }] }
  const moved = moveStoryboardShot(board, 's2', -1)
  assert.deepEqual(moved.shots.map(shot => shot.nodeId), ['n2', 'n1'])
  assert.deepEqual(board.shots.map(shot => shot.nodeId), ['n1', 'n2'])
  assert.deepEqual(removeStoryboardShot(moved, 's1').shots.map(shot => shot.nodeId), ['n2'])
})
test('reference documents retain exact text and reject empty, unsupported or oversized inputs', async () => {
  assert.deepEqual(await readDocumentReference(new File(['标题\n实际内容'], '参考.md')), { text: '标题\n实际内容', pages: undefined })
  await assert.rejects(readDocumentReference(new File([' '], 'empty.txt')), /为空/)
  await assert.rejects(readDocumentReference(new File(['binary'], 'document.docx')), /支持/)
  await assert.rejects(readDocumentReference({ size: 21 * 1024 * 1024, name: 'large.pdf' }), /20 MB/)
})

const { OriginMutationQueue } = await moduleFor('./originMutationQueue.ts')
test('parallel candidate completions retain both results on a background canvas', async () => {
  const queue = new OriginMutationQueue(), origin = { projectId: 'project', canvasId: 'background' }
  let stored = { first: 'pending', second: 'pending' }
  const save = key => queue.run(origin, async () => {
    const snapshot = { ...stored }
    await new Promise(resolve => setTimeout(resolve, 5))
    stored = { ...snapshot, [key]: 'success' }
  })
  await Promise.all([save('first'), save('second')])
  assert.deepEqual(stored, { first: 'success', second: 'success' })
})

test('a failed canvas write does not block later writes or another canvas', async () => {
  const queue = new OriginMutationQueue(), first = { projectId: 'p', canvasId: 'a' }, second = { projectId: 'p', canvasId: 'b' }
  let release
  const waiting = queue.run(first, () => new Promise(resolve => { release = resolve }))
  assert.equal(await queue.run(second, async () => 'other canvas'), 'other canvas')
  release(); await waiting
  await assert.rejects(queue.run(first, async () => { throw new Error('storage error') }), /storage error/)
  assert.equal(await queue.run(first, async () => 'recovered'), 'recovered')
})

const { creationCandidatePositions,storyboardPanelPlacement } = await moduleFor('./creationLayout.ts')

test('storyboard panel stays inside short and narrow viewports even when its group is at the bottom right',()=>{
  for(const viewport of [{width:1280,height:720},{width:1920,height:900},{width:375,height:667},{width:320,height:400}]){
    const placement=storyboardPanelPlacement(viewport,{x:viewport.width,y:viewport.height})
    const width=Math.min(520,viewport.width-32),height=Math.min(640,viewport.height-120)
    assert.ok(placement.left-width/2>=16)
    assert.ok(placement.left+width/2<=viewport.width-16)
    assert.ok(placement.top>=16)
    assert.ok(placement.top+height<=viewport.height-16)
  }
})
test('successive comparison rounds avoid earlier results and unrelated canvas nodes', () => {
  const source = { x: 10, y: 20, width: 320, height: 260 }
  const first = creationCandidatePositions(source, 2, [])
  assert.equal(first[0].y, source.y)
  assert.equal(first[1].x - first[0].x, 368)
  const occupied = first.map(position => ({ ...position, width: 320, height: 260 }))
  occupied.push({ x: first[1].x, y: 330, width: 320, height: 100 })
  const next = creationCandidatePositions(source, 2, occupied)
  assert.ok(next.every(position => position.y > 430))
  assert.equal(next[0].y, next[1].y)
  assert.deepEqual(first, [{ x: 410, y: 20 }, { x: 778, y: 20 }])
})
