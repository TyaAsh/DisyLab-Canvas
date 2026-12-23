import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'
let code=ts.transpileModule(await fs.readFile(new URL('./hfsyAccount.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
code=code.replace(/import \{[^}]+\} from '\.\/providerTransport';?/, 'const providerFetch=(...args)=>fetch(...args); const withProviderDeadline=(run,signal)=>run(signal);')
const moduleUrl='data:text/javascript;base64,'+Buffer.from(code).toString('base64')
const {normalizeHfsyAccount,safeAccountMessage,fetchHfsyAccount,fetchHfsyAccountLogs,fetchHfsyBalance,getCachedHfsyBalance,getCachedHfsyAccount,isConnectedHfsyAccount,readHfsyAccountResponse,HFSY_ACCOUNT_REFRESH_INTERVAL_MS}=await import(moduleUrl)

test('empty HTTP 429 is identified as a rate limit before JSON parsing and respects Retry-After',async()=>{
 await assert.rejects(readHfsyAccountResponse(new Response(null,{status:429,headers:{'Retry-After':'45'}})),error=>error.status===429&&error.retryAfterMs===45000&&/HTTP 429/.test(error.message)&&!/无法识别/.test(error.message))
 for(const status of [401,403,502]) await assert.rejects(readHfsyAccountResponse(new Response(null,{status})),error=>error.status===status)
 await assert.rejects(readHfsyAccountResponse(new Response('<!doctype html><html>app</html>',{headers:{'Content-Type':'text/html'}})),/返回了网页/)
})

test('simultaneous toolbar and panel fund reads share a single upstream request',async t=>{
 let count=0,release
 t.mock.method(globalThis,'fetch',async(path)=>{
   count++
   if(path.endsWith('/fund')) { await new Promise(resolve=>{release=resolve});return Response.json({success:true,data:{balance:20}}) }
   if(path.endsWith('/api/status'))return Response.json({data:{usd_exchange_rate:1}})
   return Response.json({data:[]})
 })
 const toolbar=fetchHfsyBalance('shared-pending-key'),panel=fetchHfsyAccount('shared-pending-key')
 assert.equal(count,1);release()
 const [balance,account]=await Promise.all([toolbar,panel]);assert.equal(balance.amount,20);assert.equal(account.available,20)
 assert.equal(count,5)
})

test('a rate limit stops remaining account requests and later refreshes wait locally',async t=>{
 let count=0;t.mock.method(globalThis,'fetch',async()=>{count++;return new Response(null,{status:429,headers:{'Retry-After':'60'}})})
 await assert.rejects(fetchHfsyAccount('cooldown-fixture-key'),/HTTP 429/)
 await assert.rejects(fetchHfsyBalance('cooldown-fixture-key',undefined,true),/HTTP 429/)
 assert.equal(count,1)
})

for (const limitedPath of ['/api/usage/token/', '/api/log/token']) test(`partial account success retains balance and cooldown when ${limitedPath} is limited`,async t=>{
 const seen=[]
 t.mock.method(globalThis,'fetch',async path=>{
   seen.push(path)
   if(path.endsWith(limitedPath))return new Response(null,{status:429,headers:{'Retry-After':'27'}})
   if(path.endsWith('/fund'))return Response.json({data:{balance:87.25}})
   if(path.endsWith('/api/status'))return Response.json({data:{usd_exchange_rate:1}})
   return Response.json({data:[]})
 })
 const apiKey=`partial-limit-${limitedPath}`,before=Date.now(),data=await fetchHfsyAccount(apiKey)
 assert.equal(data.available,87.25);assert.equal(data.logsAvailable,false)
 assert.ok(data.retryAt>=before+28000);assert.ok(data.retryAt<=Date.now()+28000)
 assert.ok(data.warnings.some(message=>message.includes('HTTP 429')))
 assert.equal(seen.length,limitedPath==='/api/usage/token/'?3:5)
 const repeated=await fetchHfsyAccount(apiKey,undefined,true)
 assert.equal(repeated.available,87.25);assert.equal(repeated.logsAvailable,false)
 assert.ok(repeated.warnings.some(message=>message.includes('HTTP 429')))
 assert.equal(seen.length,limitedPath==='/api/usage/token/'?3:5)
})

test('leaving one balance consumer does not abort another consumer of the same read',async t=>{
 let release,count=0;t.mock.method(globalThis,'fetch',async()=>{count++;await new Promise(resolve=>{release=resolve});return Response.json({data:{balance:3}})})
 const controller=new AbortController(),leaving=fetchHfsyBalance('consumer-isolation-key',controller.signal),remaining=fetchHfsyBalance('consumer-isolation-key')
 controller.abort();await assert.rejects(leaving,error=>error.name==='AbortError');release();assert.equal((await remaining).amount,3);assert.equal(count,1)
})

test('balance and account navigation require a connected HFSY account',()=>{
 const connected={baseUrl:'https://www.hfsyapi.cn/v1',apiKey:'mock'}
 assert.equal(isConnectedHfsyAccount(connected),true)
 for(const baseUrl of ['https://api.hfsyapi.cn/v1','https://apigo.hfsyapi.cn/v1','https://hfsyapi.cn/v1']) assert.equal(isConnectedHfsyAccount({...connected,baseUrl}),true)
 for(const patch of [{apiKey:''},{apiKey:'  '},{enabled:false},{disconnected:true},{baseUrl:'https://other.test/v1'},{baseUrl:'https://hfsyapi.cn.attacker.test/v1'},{baseUrl:'https://key@www.hfsyapi.cn/v1'},{baseUrl:''}]) assert.equal(isConnectedHfsyAccount({...connected,...patch}),false)
})

test('toolbar polls only the official fund endpoint and preserves zero CNY without conversion',async t=>{
 let count=0,now=Date.now();t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async(path,init)=>{
   count++; assert.equal(path,'/hfsy/__root__/api/usage/token/fund');assert.equal(init.method,'GET')
   assert.equal(init.headers.Authorization,'Bearer test-key');assert.equal(init.headers['X-DisyLab-HFSY-Base'],'https://www.hfsyapi.cn/v1')
   assert.equal(init.cache,'no-store');assert.equal(init.credentials,'omit')
   return Response.json({success:true,data:{balance:count===1?'123.45':0}})
 })
 assert.equal((await fetchHfsyBalance('test-key')).amount,123.45)
 now+=30_001
 assert.equal((await fetchHfsyBalance('test-key',undefined,true)).amount,0)
 assert.equal(count,2)
})

test('missing or failed balance is an error, never a fabricated zero',async t=>{
 let payload={success:true,data:{}},status=200
 t.mock.method(globalThis,'fetch',async()=>Response.json(payload,{status}))
 await assert.rejects(fetchHfsyBalance('mock'),/有效金额/)
 payload={success:false,message:'invalid token sk-privatekey123456'};status=401
 await assert.rejects(fetchHfsyBalance('mock-auth'),error=>!error.message.includes('privatekey123456')&&error.message.includes('隐藏'))
 await assert.rejects(fetchHfsyBalance(''),/先.*连接/)
})
test('account cents and key/log quota use distinct units, unlimited key is not unlimited account balance',()=>{
 const data=normalizeHfsyAccount({fund:{success:true,data:{balance:123.45}},subscription:{hard_limit_usd:20},usage:{total_usage:125},key:{data:{total_used:625000,total_available:0,unlimited_quota:true}},status:{data:{quota_per_unit:500000,usd_exchange_rate:1}},logs:{data:[{id:1,type:2,quota:600000,created_at:2},{id:2,type:6,quota:250000,created_at:3}]}})
 assert.equal(data.available,123.45);assert.equal(data.spent,1.25);assert.equal(data.keySpent,1.25);assert.equal(data.keyAvailable,null);assert.equal(data.keyUnlimited,true)
 assert.equal(data.logs[1].amount,1.2);assert.equal(data.logs[0].kind,'refund');assert.equal(data.currency,'CNY')
})
test('missing values remain unknown and a real zero stays zero',()=>{
 const missing=normalizeHfsyAccount({});assert.equal(missing.available,null);assert.equal(missing.keyAvailable,null);assert.equal(missing.currency,'USD')
 const zero=normalizeHfsyAccount({fund:{data:{balance:0}},subscription:{hard_limit_usd:0},usage:{total_usage:0},key:{data:{total_available:0,total_used:0}}});assert.equal(zero.available,0);assert.equal(zero.keyAvailable,0)
})

test('fund success with missing conversion never labels USD or quota amounts as CNY at 1:1',()=>{
 const data=normalizeHfsyAccount({fund:{success:true,data:{balance:100}},usage:{total_usage:250},subscription:{hard_limit_usd:20},key:{data:{total_available:500000,total_used:500000}},logs:{data:[{id:1,type:2,quota:500000,prompt_tokens:128}]}})
 assert.equal(data.available,100);assert.equal(data.currency,'CNY')
 for(const field of ['spent','granted','keyAvailable','keySpent']) assert.equal(data[field],null,field)
 assert.equal(data.logs[0].amount,null);assert.equal(data.logs[0].promptTokens,128);assert.ok(data.warnings.length)
})
test('fund query preserves bearer auth in a header, token trailing slash and partial results',async t=>{
 const seen=[];t.mock.method(globalThis,'fetch',async(path,init)=>{
  seen.push(path);assert.equal(init.cache,'no-store');assert.equal(path.includes('partial-query-key'),false)
  if(path.endsWith('/api/status'))return Response.json({data:{quota_per_unit:500000,usd_exchange_rate:1}})
  assert.equal(init.headers.Authorization,'Bearer partial-query-key')
  if(path.endsWith('/fund'))return Response.json({success:true,data:{balance:27.5}})
  if(path.endsWith('/api/usage/token/'))return Response.json({code:true,data:{unlimited_quota:true,total_used:1250000}})
  if(path.endsWith('/billing/usage'))return Response.json({total_usage:250})
  if(path.endsWith('/subscription'))return Response.json({hard_limit_usd:30})
  return Response.json({success:false,message:'temporarily unavailable'},{status:503})
 });const value=await fetchHfsyAccount('partial-query-key',undefined,true);assert.equal(value.available,27.5);assert.equal(value.keySpent,2.5);assert.equal(value.spent,2.5);assert.equal(value.warnings.length,1);assert.equal(value.logs.length,0);assert.ok(seen.includes('/hfsy/__root__/api/usage/token/'));assert.equal(seen.some(p=>p.includes('/api/user/self')),false)
})

test('balance reads reuse five-minute data, preserve its timestamp and throttle manual refresh bursts',async t=>{
 let now=Date.now(),count=0;t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async()=>{count++;return Response.json({data:{balance:count}})})
 assert.equal(HFSY_ACCOUNT_REFRESH_INTERVAL_MS,300_000)
 const first=await fetchHfsyBalance('low-frequency-balance')
 now+=29_999
 const recent=await fetchHfsyBalance('low-frequency-balance',undefined,true)
 assert.deepEqual(recent,first);assert.equal(count,1)
 now+=2;assert.equal((await fetchHfsyBalance('low-frequency-balance',undefined,true)).amount,2)
 now+=299_999;assert.equal((await fetchHfsyBalance('low-frequency-balance')).amount,2);assert.equal(count,2)
 now+=2;assert.equal((await fetchHfsyBalance('low-frequency-balance')).amount,3);assert.equal(count,3)
})

test('reopening the account panel reuses cached reads; public status survives manual refresh and unused subscription is skipped',async t=>{
 let now=Date.now();const seen=[];t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async path=>{
  seen.push(path)
  if(path.endsWith('/fund'))return Response.json({data:{balance:5}})
  if(path.endsWith('/api/status'))return Response.json({data:{usd_exchange_rate:1}})
  return Response.json({data:[]})
 })
 await fetchHfsyAccount('low-frequency-panel');assert.equal(seen.length,5)
 now+=29_999;await fetchHfsyAccount('low-frequency-panel',undefined,true);assert.equal(seen.length,5)
 now+=2;await fetchHfsyAccount('low-frequency-panel',undefined,true);assert.equal(seen.length,9)
 now+=299_999;await fetchHfsyAccount('low-frequency-panel');assert.equal(seen.length,9)
 now+=2;await fetchHfsyAccount('low-frequency-panel');assert.equal(seen.length,13)
 assert.equal(seen.filter(path=>path.endsWith('/api/status')).length,1)
 assert.equal(seen.some(path=>path.endsWith('/subscription')),false)
})
test('log projection excludes account identifiers and removes credentials from server messages',()=>{
 const data=normalizeHfsyAccount({logs:{data:[{id:1,type:5,ip:'private',username:'private',api_key:'private',content:'bad sk-testsecret123456789 Bearer secretvalue https://host.test/?key=secret'}]}})
 const output=JSON.stringify(data.logs);for(const value of ['testsecret123','secretvalue','username','private','?key='])assert.equal(output.includes(value),false)
 assert.equal(data.logs[0].kind,'error');assert.ok(safeAccountMessage('sk-longsecret').includes('隐藏'))
})

test('an expired successful balance and usage survive a 429 without a fabricated update time',async t=>{
 let now=Date.now(),limited=false,count=0;t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async path=>{
  count++
  if(limited)return new Response(null,{status:429,headers:{'Retry-After':'60'}})
  if(path.endsWith('/fund'))return Response.json({data:{balance:14.72}})
  if(path.endsWith('/api/status'))return Response.json({data:{usd_exchange_rate:1}})
  if(path.endsWith('/api/usage/token/'))return Response.json({data:{total_used:215880000,unlimited_quota:true}})
  return Response.json({total_usage:43176})
 })
 const first=await fetchHfsyAccount('stale-recovery-key',undefined,false,false);assert.equal(count,4)
 now+=300_001;limited=true
 const stale=await fetchHfsyAccount('stale-recovery-key',undefined,false,false)
 assert.equal(stale.available,14.72);assert.equal(stale.spent,431.76);assert.equal(stale.keySpent,431.76)
 assert.equal(stale.stale,true);assert.equal(stale.updatedAt,first.updatedAt);assert.ok(stale.warnings.some(warning=>warning.includes('HTTP 429')))
 const toolbar=await fetchHfsyBalance('stale-recovery-key');assert.equal(toolbar.amount,14.72);assert.equal(toolbar.stale,true)
 assert.equal(toolbar.updatedAt,first.updatedAt);assert.equal(count,5)
})

test('logs are explicit and their cooldown does not block a later balance read',async t=>{
 let now=Date.now();const seen=[];t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async path=>{
  seen.push(path)
  if(path.endsWith('/api/log/token'))return new Response(null,{status:429,headers:{'Retry-After':'60'}})
  if(path.endsWith('/fund'))return Response.json({data:{balance:9}})
  if(path.endsWith('/api/status'))return Response.json({data:{usd_exchange_rate:1}})
  return Response.json({data:[]})
 })
 const account=await fetchHfsyAccount('independent-log-key',undefined,false,false)
 assert.equal(account.available,9);assert.equal(seen.length,4);assert.equal(seen.some(path=>path.endsWith('/api/log/token')),false)
 await assert.rejects(fetchHfsyAccountLogs('independent-log-key'),error=>error.status===429)
 now+=31_000;await fetchHfsyBalance('independent-log-key',undefined,true)
 assert.equal(seen.length,6);assert.ok(seen.at(-1).endsWith('/fund'))
 await assert.rejects(fetchHfsyAccountLogs('independent-log-key'),error=>error.status===429);assert.equal(seen.length,6)
})

for(const status of [401,403]) test(`fund HTTP ${status} clears last-known data instead of displaying it as a fallback`,async t=>{
 let now=Date.now(),invalid=false;t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async()=>invalid?new Response(null,{status}):Response.json({data:{balance:0}}))
 const key=`auth-clears-${status}`;assert.equal((await fetchHfsyAccount(key)).available,0)
 now+=300_001;invalid=true
 await assert.rejects(fetchHfsyAccount(key),error=>error.status===status)
 assert.equal(getCachedHfsyBalance(key),null);assert.equal(getCachedHfsyAccount(key),null)
})

test('a concurrent authentication failure invalidates the whole older account query before further requests',async t=>{
 let now=Date.now(),hold=false,invalid=false,release;const seen=[]
 t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async path=>{
  seen.push(path)
  if(path.endsWith('/fund'))return invalid?new Response(null,{status:401}):Response.json({data:{balance:6}})
  if(path.endsWith('/api/status'))return Response.json({data:{usd_exchange_rate:1}})
  if(hold&&path.endsWith('/api/usage/token/'))await new Promise(resolve=>{release=resolve})
  return Response.json({data:[]})
 })
 const key='concurrent-invalidation';await fetchHfsyAccount(key)
 now+=300_001;hold=true
 const group=fetchHfsyAccount(key,undefined,true)
 const rejected=assert.rejects(group,error=>error.status===401)
 for(let i=0;i<30&&!release;i++)await Promise.resolve()
 assert.equal(typeof release,'function')
 now+=31_001;invalid=true;await assert.rejects(fetchHfsyBalance(key,undefined,true),error=>error.status===401)
 const requestsAtInvalidation=seen.length;release();await rejected
 assert.equal(seen.length,requestsAtInvalidation);assert.equal(getCachedHfsyAccount(key),null)
})

test('session reload restores only the same credential snapshot and cooldown without an upstream request',async t=>{
 const before=Object.getOwnPropertyDescriptor(globalThis,'window'),values=new Map()
 const storage={get length(){return values.size},key:index=>[...values.keys()][index]??null,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)}
 Object.defineProperty(globalThis,'window',{configurable:true,value:{sessionStorage:storage}})
 t.after(()=>before?Object.defineProperty(globalThis,'window',before):delete globalThis.window)
 let now=Date.now(),limited=false,count=0;t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async path=>{
  count++;if(limited)return new Response(null,{status:429,headers:{'Retry-After':'60'}})
  if(path.endsWith('/fund'))return Response.json({data:{balance:0,api_key:'must-not-persist',username:'private'}})
  if(path.endsWith('/api/status'))return Response.json({data:{usd_exchange_rate:1}})
  if(path.endsWith('/api/usage/token/'))return Response.json({data:{total_used:500000,key:'must-not-persist'}})
  return Response.json({total_usage:100})
 })
 const key='session-restart-secret',firstModule=await import(moduleUrl+'#session-before')
 const initial=await firstModule.fetchHfsyAccount(key,undefined,false,false)
 assert.equal(count,4);now+=300_001;limited=true
 const stale=await firstModule.fetchHfsyBalance(key);assert.equal(stale.stale,true);assert.equal(count,5)
 const reload=await import(moduleUrl+'#session-after')
 const recovered=await reload.fetchHfsyBalance(key)
 assert.equal(recovered.amount,0);assert.equal(recovered.stale,true);assert.equal(recovered.updatedAt,initial.updatedAt);assert.equal(count,5)
 const account=await reload.fetchHfsyAccount(key,undefined,false,false)
 assert.equal(account.spent,1);assert.equal(account.keySpent,1);assert.equal(count,5)
 const encoded=JSON.stringify([...values]);for(const secret of [key,'must-not-persist','username','api_key'])assert.equal(encoded.includes(secret),false)
 await assert.rejects(reload.fetchHfsyBalance('another-credential'),error=>error.status===429)
 assert.equal(reload.getCachedHfsyBalance('another-credential'),null)
 now+=24*60*60_000+1
 const expired=await import(moduleUrl+'#session-expired');await expired.restoreHfsyAccountCache(key)
 assert.equal(expired.getCachedHfsyBalance(key),null)
 reload.clearHfsyAccountCache();assert.equal(values.size,0)
})
