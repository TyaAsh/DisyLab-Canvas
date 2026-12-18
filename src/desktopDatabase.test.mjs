import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'
let code=ts.transpileModule(await fs.readFile(new URL('./desktopDatabase.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
code=code.replace(/import \{[^}]+\} from '\.\/desktopNative';?/, 'const nativeInvoke=()=>Promise.reject(Error("not available in this test"));const encodeNativeValue=async v=>v;const decodeNativeValue=async v=>v;')
const {createDesktopDatabase,NATIVE_BUCKETS}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
function setup(){
 const rows=new Map(),batches=[]
 const storage={get:async(s,k)=>structuredClone(rows.get(s)?.get(k)),list:async s=>structuredClone([...(rows.get(s)?.values()??[])]),encode:async v=>structuredClone(v),decode:async v=>structuredClone(v),batch:async ops=>{const next=structuredClone(rows);for(const op of ops){if(!next.has(op.store))next.set(op.store,new Map());const store=next.get(op.store);if(op.op==='put')store.set(op.key,op.value);if(op.op==='delete')store.delete(op.key);if(op.op==='clear')store.clear()}rows.clear();for(const [k,v]of next)rows.set(k,v);batches.push(ops)}}
 return{db:createDesktopDatabase(storage),rows,batches,storage}
}
const result=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})
const complete=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})
test('SQLite facade keeps callback-added updates in one atomic write batch and reads its own writes',async()=>{
 const s=setup(),tx=s.db.transaction(['canvases','workspace-projects'],'readwrite'),done=complete(tx)
 const store=tx.objectStore('canvases');store.put({id:'one',projectId:'p',value:1})
 const request=store.get('one');request.onsuccess=()=>{assert.equal(request.result.value,1);tx.objectStore('workspace-projects').put({id:'p',updated:true})}
 await done;assert.equal(s.batches.length,1);assert.equal(s.rows.get('workspace-projects').get('p').updated,true)
})
test('aborts and request errors never commit a partial write set',async()=>{
 const s=setup(),tx=s.db.transaction('canvases','readwrite'),done=complete(tx);tx.objectStore('canvases').put({id:'one'});tx.abort();await assert.rejects(done);assert.equal(s.batches.length,0)
 const failing=setup();failing.storage.get=async()=>{throw Error('read failed')};const other=failing.db.transaction('canvases','readwrite'),failed=complete(other);other.objectStore('canvases').put({id:'two'});other.objectStore('canvases').get('bad');await assert.rejects(failed,/read failed/);assert.equal(failing.batches.length,0)
})
test('index cursors delete only matching project records and later transactions see committed values',async()=>{
 const s=setup(),write=s.db.transaction('agent-sessions','readwrite'),ready=complete(write);for(const value of [{id:'a',projectId:'p'},{id:'b',projectId:'other'}])write.objectStore('agent-sessions').put(value);await ready
 const tx=s.db.transaction('agent-sessions','readwrite'),done=complete(tx),request=tx.objectStore('agent-sessions').index('projectId').openKeyCursor('p')
 request.onsuccess=()=>{const cursor=request.result;if(cursor){tx.objectStore('agent-sessions').delete(cursor.primaryKey);cursor.continue()}}
 await done
 const read=s.db.transaction('agent-sessions','readonly');assert.deepEqual((await result(read.objectStore('agent-sessions').getAll())).map(v=>v.id),['b'])
})
test('writes queued after promise-based inventory reads are committed before completion',async()=>{
 const s=setup(),write=s.db.transaction('history-media','readwrite'),ready=complete(write);write.objectStore('history-media').put({id:'orphan'});await ready
 const tx=s.db.transaction(NATIVE_BUCKETS,'readwrite'),done=complete(tx)
 await Promise.all(NATIVE_BUCKETS.map(name=>result(tx.objectStore(name).getAll())))
 tx.objectStore('history-media').delete('orphan');await done;assert.equal(s.rows.get('history-media').size,0)
})
