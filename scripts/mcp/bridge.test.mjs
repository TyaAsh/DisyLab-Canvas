import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { request as httpRequest } from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { APP_URLS, createBridge } from './bridge.mjs'
import { createDisylabServer } from './server.mjs'
const origin='http://127.0.0.1:1420'
function ticket(bridge){return JSON.parse(Buffer.from(new URL(bridge.pairing(origin+'/').url).hash.split('=')[1],'base64url').toString())}
const pair=async(bridge,code,extra={})=>fetch(bridge.baseUrl+'/pair',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({code,projectId:'project-a',canvasId:'canvas-a',projectName:'Test',write:true,generate:true,...extra})})
const headers=token=>({Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'})

test('pairing never guesses a site and explicit links stay bound to their requested origin',async t=>{
 const bridge=await createBridge();t.after(()=>bridge.close())
 assert.throws(()=>bridge.pairing(),/app_url/)
 for(const appUrl of APP_URLS){
  const connection=bridge.pairing(appUrl),url=new URL(connection.url)
  assert.equal(url.origin,new URL(appUrl).origin)
  const details=JSON.parse(Buffer.from(url.hash.split('=')[1],'base64url').toString())
  const wrongOrigin=url.origin===origin?'https://disylab.pages.dev':origin
  const send=pageOrigin=>fetch(bridge.baseUrl+'/pair',{method:'POST',headers:{Origin:pageOrigin,'Content-Type':'application/json'},body:JSON.stringify({code:details.code,projectId:'project-a',canvasId:'canvas-a'})})
  assert.equal((await send(wrongOrigin)).status,403)
  assert.equal((await send(url.origin)).status,200)
 }
})

test('loopback pairing validates Origin, one-time code, expiry, permissions, Host and token',async t=>{
 let now=Date.now();const bridge=await createBridge({now:()=>now});t.after(()=>bridge.close())
 const first=ticket(bridge)
 assert.equal((await fetch(bridge.baseUrl+'/health',{headers:{Origin:'https://evil.example'}})).status,403)
 const forgedHost=await new Promise((resolve,reject)=>{const request=httpRequest(bridge.baseUrl+'/health',{headers:{Host:'evil.example'}},response=>{response.resume();resolve(response.statusCode)});request.on('error',reject);request.end()})
 assert.equal(forgedHost,403)
 assert.equal((await fetch(bridge.baseUrl+'/poll',{headers:{Origin:origin}})).status,401)
 const response=await pair(bridge,first.code,{write:false,generate:false});assert.equal(response.status,200);const {token}=await response.json()
 assert.equal((await pair(bridge,first.code)).status,403)
 assert.equal(bridge.status().connected,true)
 await assert.rejects(bridge.call('edit_canvas'),/未授权/);await assert.rejects(bridge.call('start_generation'),/未授权/)
 assert.equal((await fetch(bridge.baseUrl+'/poll',{headers:headers(token)})).status,200)
 const expired=ticket(bridge);now+=6*60*1000
 assert.equal((await pair(bridge,expired.code)).status,403)
})
test('long poll delivers a command once and resolves only the corresponding authenticated reply',async t=>{
 const bridge=await createBridge();t.after(()=>bridge.close());const {token}=await(await pair(bridge,ticket(bridge).code)).json()
 const result=bridge.call('get_canvas',{canvas_id:'canvas-a'})
 const {commands}=await(await fetch(bridge.baseUrl+'/poll',{headers:headers(token)})).json();assert.equal(commands.length,1);assert.equal(commands[0].projectId,'project-a')
 assert.equal((await fetch(bridge.baseUrl+'/reply',{method:'POST',headers:headers('wrong-token'),body:JSON.stringify({id:commands[0].id,result:{bad:true}})})).status,401)
 await fetch(bridge.baseUrl+'/reply',{method:'POST',headers:headers(token),body:JSON.stringify({id:commands[0].id,result:{canvas_id:'canvas-a'}})})
 assert.deepEqual(await result,{canvas_id:'canvas-a'})
})
test('timeouts never repeat commands and disconnect rejects outstanding work',async t=>{
 const bridge=await createBridge({timeout:30});t.after(()=>bridge.close());const {token}=await(await pair(bridge,ticket(bridge).code)).json()
 await assert.rejects(bridge.call('start_generation',{operation_id:'same-operation'}),/超时/)
 const pending=bridge.call('get_canvas');const rejection=assert.rejects(pending,/断开/)
 await fetch(bridge.baseUrl+'/disconnect',{method:'POST',headers:headers(token)});await rejection
 assert.equal(bridge.status().connected,false)
})
test('a real MCP client negotiates tools, pairs a page, calls a tool and receives structured results',async t=>{
 const instance=await createDisylabServer(),client=new Client({name:'integration-test',version:'1.0.0'})
 const [a,b]=InMemoryTransport.createLinkedPair();await Promise.all([instance.server.connect(b),client.connect(a)])
 t.after(async()=>{await client.close();await instance.close()})
 const listed=await client.listTools();assert.ok(listed.tools.some(tool=>tool.name==='disylab_start_generation'));assert.ok(listed.tools.some(tool=>tool.name==='disylab_get_asset'))
 assert.ok(listed.tools.find(tool=>tool.name==='disylab_connect').inputSchema.required.includes('app_url'))
 const missingAddress=await client.callTool({name:'disylab_connect',arguments:{}})
 assert.equal(missingAddress.isError,true)
 assert.ok(!JSON.stringify(missingAddress).includes('#disylab-mcp='))
 const connection=await client.callTool({name:'disylab_connect',arguments:{app_url:origin+'/'}})
 const details=JSON.parse(Buffer.from(new URL(connection.structuredContent.url).hash.split('=')[1],'base64url').toString())
 const {token}=await(await pair(instance.bridge,details.code)).json()
 const call=client.callTool({name:'disylab_get_context',arguments:{}})
 const {commands}=await(await fetch(instance.bridge.baseUrl+'/poll',{headers:headers(token)})).json()
 await fetch(instance.bridge.baseUrl+'/reply',{method:'POST',headers:headers(token),body:JSON.stringify({id:commands[0].id,result:{canvas_id:'canvas-a',nodes:[]}})})
 const result=await call;assert.equal(result.structuredContent.canvas_id,'canvas-a');assert.equal(result.isError,undefined)
})
test('media returns a local file, inline image and readable MCP resource; import rejects workspace escapes',async t=>{
 const directory=await mkdtemp(path.join(tmpdir(),'disylab-mcp-')),png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')
 const calls=[],bridge={call:async(command,args)=>{calls.push({command,args});return command==='get_asset'?{mimeType:'image/png',name:'test.png',data:png.toString('base64')}:{node_id:'imported'}},status:()=>({connected:true}),pairing:()=>({url:'test'}),close:async()=>{}}
 const instance=await createDisylabServer({bridge,workspaceRoot:directory,exportsDir:path.join(directory,'exports')}),client=new Client({name:'media-test',version:'1'})
 const [a,b]=InMemoryTransport.createLinkedPair();await Promise.all([instance.server.connect(b),client.connect(a)])
 t.after(async()=>{await client.close();await instance.close();await rm(directory,{recursive:true,force:true})})
 const asset=await client.callTool({name:'disylab_get_asset',arguments:{canvas_id:'canvas-a',node_id:'image-a'}})
 assert.ok(asset.content.some(item=>item.type==='image'));assert.deepEqual(await readFile(asset.structuredContent.file_path),png)
 const resource=await client.readResource({uri:asset.structuredContent.uri});assert.equal(resource.contents[0].blob,png.toString('base64'))
 await writeFile(path.join(directory,'input.png'),png)
 const imported=await client.callTool({name:'disylab_import_asset',arguments:{file_path:'input.png',canvas_id:'canvas-a',operation_id:'import-operation'}})
 assert.equal(imported.structuredContent.node_id,'imported');assert.equal(calls.at(-1).args.file_path,undefined)
 const escaped=await client.callTool({name:'disylab_import_asset',arguments:{file_path:process.execPath,canvas_id:'canvas-a',operation_id:'escape-operation'}})
 assert.equal(escaped.isError,true);assert.equal(calls.length,2)
})
