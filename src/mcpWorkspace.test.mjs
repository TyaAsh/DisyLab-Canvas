import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const code=ts.transpileModule(await readFile(new URL('./mcpWorkspace.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {createMcpWorkspace,mcpRevision,presentMcpNode}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))

test('MCP media cards get usable geometry, preserve resizing and restore only matching saved media URLs',()=>{
 const node={id:'test',position:{x:0,y:0},data:{kind:'video',videoAspectRatio:'16:9'}}
 assert.deepEqual(presentMcpNode(node).style,{width:384,height:216})
 const image={...node,data:{kind:'image',imageAspectRatio:'16:9',imageMediaId:'saved'}}
 const sized=presentMcpNode(image)
 assert.ok(sized.style.width>=300 && sized.style.height>=180)
 const resized={...image,style:{width:600,height:320}}
 assert.equal(presentMcpNode(resized),resized)
 assert.equal(presentMcpNode(image,{...image,data:{...image.data,imageUrl:'blob:live'}}).data.imageUrl,'blob:live')
 assert.equal(presentMcpNode(image,{...image,data:{...image.data,imageMediaId:'old',imageUrl:'blob:wrong'}}).data.imageUrl,undefined)
 assert.equal(presentMcpNode(image,undefined,new Map([['saved','blob:cached']])).data.imageUrl,'blob:cached')
 assert.equal(presentMcpNode(sized),sized)
})
function setup(grant={projectId:'project-a',write:true,generate:true}){
 const storage=new Map(),tasks=[],events=[]
 let graph={projectId:'project-a',canvasId:'canvas-a',name:'测试画布',nodes:[{id:'image-a',position:{x:0,y:0},data:{kind:'image',title:'图片',body:'画一只猫',apiKey:'must-not-return',imageModelConnectionId:'conn',imageModelId:'image-model'}}],edges:[]},commits=0,generations=0,busy=false
 const workspace={getGraph:async id=>id==='foreign'?{...graph,projectId:'foreign-project'}:structuredClone(graph),commitGraph:async(next,revision)=>{assert.equal(revision,mcpRevision(graph));graph=structuredClone(next);commits++},listCanvases:async projectId=>{assert.equal(projectId,'project-a');return[{id:'canvas-a',name:'测试画布'}]},models:()=>[{connection_id:'conn',model_id:'image-model',name:'图片模型',provider:'测试',capability:'image'}],generate:async()=>{generations++;busy=true;await new Promise(resolve=>tasks.push(resolve));busy=false;graph.nodes[0].data.imageMediaId='result-'+generations},cancel:()=>{busy=false},isBusy:()=>busy,readMedia:async()=>({blob:new Blob(['asset'],{type:'image/png'}),name:'cat.png'}),saveMedia:async()=> 'new-media',storage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)},activity:message=>events.push(message)}
 const adapter=createMcpWorkspace(()=>workspace,grant)
 const call=(command,args={})=>adapter.handle({id:crypto.randomUUID(),projectId:grant.projectId,command,args,expiresAt:Date.now()+60000})
 const edit=async(operations,extra={})=>call('edit_canvas',{canvas_id:'canvas-a',expected_revision:mcpRevision(graph),operation_id:crypto.randomUUID(),operations,...extra})
 return{workspace,adapter,call,edit,tasks,events,storage,get graph(){return graph},set graph(value){graph=value},get commits(){return commits},get generations(){return generations},again:()=>createMcpWorkspace(()=>workspace,grant)}
}
test('canvas reads project data and model identifiers without leaking arbitrary node fields',async()=>{
 const s=setup(),result=await s.call('get_context')
 assert.equal(result.nodes[0].body,'画一只猫');assert.equal(result.nodes[0].parameters.model_id,'image-model')
 assert.equal(JSON.stringify(result).includes('must-not-return'),false)
 assert.equal((await s.call('list_canvases')).canvases.length,1)
 await assert.rejects(s.call('get_canvas',{canvas_id:'foreign'}),/授权/)
})
test('edits are atomic, reject credential injection and preserve existing node results',async()=>{
 const s=setup();s.graph.nodes[0].data.imageMediaId='old-result'
 await assert.rejects(s.edit([{op:'update_node',node_id:'image-a',data:{body:'新提示词'}},{op:'update_node',node_id:'missing',data:{body:'oops'}}]),/节点不存在/)
 assert.equal(s.commits,0);assert.equal(s.graph.nodes[0].data.body,'画一只猫')
 await assert.rejects(s.edit([{op:'update_node',node_id:'image-a',data:{apiKey:'injected'}}]),/不允许/)
 await s.edit([{op:'update_node',node_id:'image-a',data:{body:'新的猫',connection_id:'conn',model_id:'image-model'}}])
 assert.equal(s.graph.nodes[0].data.imageMediaId,'old-result');assert.equal(s.commits,1)
})
test('create and connect supports ordered multi-step changes with optimistic revision checks',async()=>{
 const s=setup(),revision=mcpRevision(s.graph)
 const result=await s.edit([{op:'create_node',node_id:'video-b',kind:'video',x:400,y:0,data:{body:'猫向右走',seconds:6}},{op:'connect_nodes',source:'image-a',target:'video-b'}])
 assert.equal(s.graph.nodes.length,2);assert.equal(s.graph.edges[0].data.referenceSelected,true);assert.notEqual(result.revision,revision)
 await assert.rejects(s.edit([{op:'update_node',node_id:'video-b',data:{body:'stale'}}],{expected_revision:revision}),/画布已变化/)
 assert.equal(s.graph.nodes[1].data.body,'猫向右走')
})
test('retrying an edit with its original operation id never applies it twice',async()=>{
 const s=setup(),args={canvas_id:'canvas-a',expected_revision:mcpRevision(s.graph),operation_id:'stable-edit-1',operations:[{op:'create_node',node_id:'new-node',kind:'text',x:0,y:0,data:{body:'hello'}}]}
 await s.call('edit_canvas',args);await s.call('edit_canvas',args)
 const next=s.again();await next.handle({id:'retry',projectId:'project-a',command:'edit_canvas',args,expiresAt:Date.now()+1000})
 assert.equal(s.commits,1);assert.equal(s.graph.nodes.filter(n=>n.id==='new-node').length,1)
})
test('read-only grants, expired commands and revoked grants do not modify or generate',async()=>{
 const s=setup({projectId:'project-a',write:false,generate:false})
 await assert.rejects(s.edit([{op:'update_node',node_id:'image-a',data:{body:'no'}}]),/未授权/)
 await assert.rejects(s.call('start_generation',{canvas_id:'canvas-a',node_id:'image-a',operation_id:'stable-job-1'}),/未授权/)
 await assert.rejects(s.adapter.handle({id:'expired',projectId:'project-a',command:'get_context',args:{},expiresAt:1}),/过期/)
 let active=false;const revoked=setup({projectId:'project-a',write:true,generate:true,isActive:()=>active})
 await assert.rejects(revoked.call('get_context'),/撤销/)
 assert.equal(s.commits,0);assert.equal(s.generations,0)
})
test('generation is asynchronous, idempotent across reconnects, and reports the actual saved result',async()=>{
 const s=setup(),args={canvas_id:'canvas-a',node_id:'image-a',operation_id:'stable-job-1'}
 const result=await s.call('start_generation',args);assert.equal(result.task_id,'stable-job-1');assert.equal(s.generations,1)
 assert.equal((await s.call('get_task',{task_id:'stable-job-1'})).state,'running')
 await s.call('start_generation',args)
 const next=s.again();await next.handle({id:'retry',projectId:'project-a',command:'start_generation',args,expiresAt:Date.now()+1000})
 assert.equal(s.generations,1)
 s.tasks[0]();await new Promise(resolve=>setTimeout(resolve,0))
 const completed=await s.call('get_task',{task_id:'stable-job-1'});assert.equal(completed.state,'completed');assert.equal(completed.node.has_asset,true)
 assert.equal(JSON.stringify(completed).includes('must-not-return'),false)
})
test('cancellation stops local waiting without claiming provider cancellation',async()=>{
 const s=setup();await s.call('start_generation',{canvas_id:'canvas-a',node_id:'image-a',operation_id:'cancel-job-1'})
 const stopped=await s.call('cancel_task',{task_id:'cancel-job-1'})
 assert.equal(stopped.state,'stopped');assert.equal(stopped.provider_cancelled,false)
 s.tasks[0]();await new Promise(resolve=>setTimeout(resolve,0));assert.equal((await s.call('get_task',{task_id:'cancel-job-1'})).state,'stopped')
})
test('generation rejects unknown or mismatched models and unsafe node types before work starts',async()=>{
 const s=setup();await assert.rejects(s.edit([{op:'update_node',node_id:'image-a',data:{connection_id:'bad',model_id:'missing'}}]),/未连接/)
 s.workspace.models=()=>[]
 await assert.rejects(s.call('start_generation',{canvas_id:'canvas-a',node_id:'image-a',operation_id:'no-model-job'}),/启用/)
 assert.equal(s.generations,0)
})

test('pending generation acceptance blocks competing edits and a different operation on the same node',async()=>{
 const s=setup();s.workspace.isBusy=()=>false
 await s.call('start_generation',{canvas_id:'canvas-a',node_id:'image-a',operation_id:'pending-job-1'})
 await assert.rejects(s.call('start_generation',{canvas_id:'canvas-a',node_id:'image-a',operation_id:'pending-job-2'}),/正在执行/)
 await assert.rejects(s.edit([{op:'update_node',node_id:'image-a',data:{body:'do not overwrite'}}]),/正在生成/)
 assert.equal(s.generations,1);s.tasks[0]();await new Promise(resolve=>setTimeout(resolve,0))
})

test('text contents and model instructions remain independent and both affect the canvas revision',async()=>{
 const s=setup();s.graph.nodes[0].data={kind:'text',title:'文案',body:'已有文案',promptText:'润色这段文案'}
 const revision=mcpRevision(s.graph)
 await s.edit([{op:'update_node',node_id:'image-a',data:{body:'改过的文案'}}])
 assert.equal(s.graph.nodes[0].data.promptText,'润色这段文案')
 await s.edit([{op:'update_node',node_id:'image-a',data:{prompt:'翻译成英文'}}])
 const canvas=await s.call('get_context');assert.equal(canvas.nodes[0].body,'改过的文案');assert.equal(canvas.nodes[0].prompt,'翻译成英文');assert.notEqual(canvas.revision,revision)
})

test('long prompts and large canvases can be read in bounded pages without exposing extra fields',async()=>{
 const s=setup();s.graph.nodes[0].data.body='x'.repeat(30000);s.graph.nodes.push(...Array.from({length:220},(_,i)=>({id:'extra-'+i,position:{x:i,y:0},data:{kind:'text',title:'文字',body:'text'}})))
 const first=await s.call('get_canvas');assert.equal(first.nodes.length,200);assert.equal(first.next_node_offset,200);assert.equal(first.nodes[0].body_truncated,true)
 const last=await s.call('get_canvas',{node_offset:200});assert.equal(last.nodes.length,21)
 const prompt=await s.call('get_node',{node_id:'image-a',offset:16000,limit:4000});assert.equal(prompt.body.length,4000);assert.equal(prompt.body_length,30000);assert.equal(prompt.next_offset,20000)
 assert.equal(JSON.stringify(prompt).includes('must-not-return'),false)
})

test('new paid task receipts change revision while hydrated local display URLs do not',async()=>{
 const s=setup();s.graph.nodes[0].data.imageMediaId='saved-image'
 const initial=mcpRevision(s.graph);s.graph.nodes[0].data.imageUrl='blob:refreshed-display'
 assert.equal(mcpRevision(s.graph),initial)
 s.graph.nodes[0].data.videoFirstFrameMediaId='first-frame'
 const frameRevision=mcpRevision(s.graph)
 s.graph.nodes[0].data.videoFirstFrameUrl='blob:refreshed-first-frame'
 assert.equal(mcpRevision(s.graph),frameRevision)
 s.graph.nodes[0].data.pendingVideoResults=[{taskId:'new-paid-task',sourceUrl:'https://cdn.example.test/result.mp4'}]
 assert.notEqual(mcpRevision(s.graph),initial)
 await assert.rejects(s.edit([{op:'update_node',node_id:'image-a',data:{title:'stale edit'}}],{expected_revision:initial}),/画布已变化/)
 assert.equal(s.graph.nodes[0].data.pendingVideoResults[0].taskId,'new-paid-task')
})
test('assets return raw media and imports persist exactly once without overwriting simultaneous changes',async()=>{
 const s=setup(),asset=await s.call('get_asset',{canvas_id:'canvas-a',node_id:'image-a'})
 assert.equal(atob(asset.data),'asset');assert.equal(asset.mimeType,'image/png')
 const args={canvas_id:'canvas-a',operation_id:'import-asset-1',mimeType:'image/png',name:'cat.png',data:btoa('image bytes')}
 await s.call('import_asset',args);await s.call('import_asset',args)
 assert.equal(s.graph.nodes.length,2);assert.equal(s.graph.nodes[1].data.imageMediaId,'new-media');assert.equal(s.graph.nodes[1].data.kind,'upload')
 assert.ok(s.graph.nodes[1].style.width>=180);assert.ok(s.graph.nodes[1].style.height>=180)
})
test('exporting a saved video receipt passes its canvas to recovery and never requests a new generation',async()=>{
 const s=setup()
 s.graph.nodes[0].data={kind:'video',pendingVideoResults:[{id:'receipt',taskId:'paid-original'}]}
 s.workspace.readMedia=async(node,canvasId)=>{
  assert.equal(canvasId,'canvas-a');assert.equal(node.data.pendingVideoResults[0].taskId,'paid-original')
  return{blob:new Blob(['original video'],{type:'video/mp4'}),name:'original.mp4'}
 }
 const asset=await s.call('get_asset',{canvas_id:'canvas-a',node_id:'image-a'})
 assert.equal(atob(asset.data),'original video');assert.equal(s.generations,0)
})
test('revoking access during media I/O prevents the subsequent canvas mutation',async()=>{
 let active=true;const s=setup({projectId:'project-a',write:true,generate:true,isActive:()=>active})
 s.workspace.saveMedia=async()=>{active=false;return 'unused-media'}
 await assert.rejects(s.call('import_asset',{canvas_id:'canvas-a',operation_id:'revoked-import',mimeType:'image/png',name:'cat.png',data:btoa('image')}),/撤销/)
 assert.equal(s.commits,0)
})
