import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'
let code=ts.transpileModule(await fs.readFile(new URL('./hfsyAccount.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
code=code.replace(/import \{[^}]+\} from '\.\/providerTransport';?/, 'const providerFetch=(...args)=>fetch(...args); const withProviderDeadline=(run,signal)=>run(signal);')
const {normalizeHfsyAccount,safeAccountMessage,fetchHfsyAccount}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
test('account cents and key/log quota use distinct units, unlimited key is not unlimited account balance',()=>{
 const data=normalizeHfsyAccount({fund:{success:true,data:{balance:123.45}},subscription:{hard_limit_usd:20},usage:{total_usage:125},key:{data:{total_used:625000,total_available:0,unlimited_quota:true}},status:{data:{quota_per_unit:500000,usd_exchange_rate:1}},logs:{data:[{id:1,type:2,quota:600000,created_at:2},{id:2,type:6,quota:250000,created_at:3}]}})
 assert.equal(data.available,123.45);assert.equal(data.spent,1.25);assert.equal(data.keySpent,1.25);assert.equal(data.keyAvailable,null);assert.equal(data.keyUnlimited,true)
 assert.equal(data.logs[1].amount,1.2);assert.equal(data.logs[0].kind,'refund');assert.equal(data.currency,'CNY')
})
test('missing values remain unknown and a real zero stays zero',()=>{
 const missing=normalizeHfsyAccount({});assert.equal(missing.available,null);assert.equal(missing.keyAvailable,null);assert.equal(missing.currency,'USD')
 const zero=normalizeHfsyAccount({fund:{data:{balance:0}},subscription:{hard_limit_usd:0},usage:{total_usage:0},key:{data:{total_available:0,total_used:0}}});assert.equal(zero.available,0);assert.equal(zero.keyAvailable,0)
})
test('fund query preserves bearer auth in a header, token trailing slash and partial results',async t=>{
 const seen=[];t.mock.method(globalThis,'fetch',async(path,init)=>{
  seen.push(path);assert.equal(init.cache,'no-store');assert.equal(path.includes('test-key'),false)
  if(path.endsWith('/api/status'))return Response.json({data:{quota_per_unit:500000,usd_exchange_rate:1}})
  assert.equal(init.headers.Authorization,'Bearer test-key')
  if(path.endsWith('/fund'))return Response.json({success:true,data:{balance:27.5}})
  if(path.endsWith('/api/usage/token/'))return Response.json({code:true,data:{unlimited_quota:true,total_used:1250000}})
  if(path.endsWith('/billing/usage'))return Response.json({total_usage:250})
  if(path.endsWith('/subscription'))return Response.json({hard_limit_usd:30})
  return Response.json({success:false,message:'temporarily unavailable'},{status:503})
 });const value=await fetchHfsyAccount('test-key');assert.equal(value.available,27.5);assert.equal(value.keySpent,2.5);assert.equal(value.spent,2.5);assert.equal(value.warnings.length,1);assert.equal(value.logs.length,0);assert.ok(seen.includes('/hfsy/__root__/api/usage/token/'));assert.equal(seen.some(p=>p.includes('/api/user/self')),false)
})
test('log projection excludes account identifiers and removes credentials from server messages',()=>{
 const data=normalizeHfsyAccount({logs:{data:[{id:1,type:5,ip:'private',username:'private',api_key:'private',content:'bad sk-testsecret123456789 Bearer secretvalue https://host.test/?key=secret'}]}})
 const output=JSON.stringify(data.logs);for(const value of ['testsecret123','secretvalue','username','private','?key='])assert.equal(output.includes(value),false)
 assert.equal(data.logs[0].kind,'error');assert.ok(safeAccountMessage('sk-longsecret').includes('隐藏'))
})
