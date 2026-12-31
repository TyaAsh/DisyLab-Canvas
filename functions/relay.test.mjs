import test from 'node:test'
import assert from 'node:assert/strict'
import { onRequest as mediaRelay, mediaHostAllowed } from './apiyi/media.js'
import { onRequest as hfsyRelay } from './hfsy/[[path]].js'
import { onRequest as providerRelay } from './provider/[[path]].js'
import { onRequest as referenceUploadRelay } from './hfsy-reference-relay.js'

test('Jimeng downloads validate the CDN family and use its referrer without leaking HFSY credentials across redirects', async t => {
  const source = 'https://v3-dreamnia.jimeng.com/video/result.mp4?signature=keep%2Bthis%3D'
  assert.equal(mediaHostAllowed(new URL(source)), true)
  for (const url of ['http://v3-dreamnia.jimeng.com/v', 'https://v3-dreamnia.jimeng.com.attacker.test/v', 'https://other.jimeng.com/v', 'https://key@v3-dreamnia.jimeng.com/v', 'https://v3-dreamnia.jimeng.com:8443/v']) assert.equal(mediaHostAllowed(new URL(url)), false, url)
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls++
    if (calls === 1) {
      assert.equal(init.headers.get('authorization'), 'Bearer test-only')
      return new Response(null, { status: 302, headers: { location: source } })
    }
    assert.equal(String(url), source)
    assert.equal(init.headers.get('referer'), 'https://jimeng.jianying.com/')
    assert.equal(init.headers.get('origin'), 'https://jimeng.jianying.com')
    for (const name of ['authorization', 'cookie', 'x-disylab-media-authorization']) assert.equal(init.headers.get(name), null)
    return new Response('video', { headers: { 'content-type': 'video/mp4' } })
  })
  const response = await mediaRelay({ request: new Request('https://app.test/apiyi/media?url=https%3A%2F%2Fcdn.aixinai.net%2Fresult.mp4', { headers: { 'x-disylab-media-authorization': 'Bearer test-only', cookie: 'private=test' } }) })
  assert.equal(response.status, 200)
  assert.equal(await response.text(), 'video')
  assert.equal(calls, 2)
})

test('local reference uploads preserve bytes and scoped authentication at the fixed hosting service', async t => {
 const png=Buffer.from('89504e470d0a1a0a','hex')
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(String(url),'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets')
  assert.equal(init.headers.get('authorization'),'Bearer test-only-key')
  assert.equal(init.headers.has('cookie'),false)
  assert.deepEqual(Buffer.from(await new Response(init.body).arrayBuffer()),png)
  return Response.json({url:'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets?id=stored'},{status:201})
 })
 const response=await referenceUploadRelay({request:new Request('https://app.test/hfsy-reference-relay?url=https://attacker.test/',{method:'POST',headers:{'content-type':'image/png',authorization:'Bearer test-only-key',cookie:'private=secret'},body:png})})
 assert.equal(response.status,201)
 assert.equal((await response.json()).url.endsWith('?id=stored'),true)
 assert.equal((await referenceUploadRelay({request:new Request('https://app.test/hfsy-reference-relay')})).status,405)
})

test('HFSY R2 image results use the scoped media relay without changing signatures or forwarding credentials',async t=>{
  const host='38c0cdaab27ccdf82263188fbcf94809.r2.cloudflarestorage.com'
  const source=`https://${host}/images/result.png?X-Amz-Signature=test-only&X-Amz-Expires=3600`
  assert.equal(mediaHostAllowed(new URL(source)),true)
  for(const invalid of [`https://${host}.attacker.test/image.png`,`https://other.r2.cloudflarestorage.com/image.png`,`http://${host}/image.png`,`https://key@${host}/image.png`,`https://${host}:8443/image.png`])assert.equal(mediaHostAllowed(new URL(invalid)),false,invalid)
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(String(url),source)
    assert.equal(init.headers.get('authorization'),null)
    assert.equal(init.headers.get('cookie'),null)
    return new Response('image bytes',{headers:{'content-type':'image/png'}})
  })
  const response=await mediaRelay({request:new Request(`https://app.test/apiyi/media?url=${encodeURIComponent(source)}`,{headers:{authorization:'Bearer private-test',cookie:'private=test'}})})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),'*')
  assert.equal(await response.text(),'image bytes')
})

test('media relay accepts the actual HFSY Jianying download family without forwarding API keys', async (t) => {
  for (const host of ['v11-octo-download.jianying.com','v6-octo-download.jianying.com']) assert.equal(mediaHostAllowed(new URL(`https://${host}/video/file.mp4`)),true)
  for (const url of ['https://v11-octo-download.jianying.com.attacker.test/video','https://other.jianying.com/video','http://v11-octo-download.jianying.com/video','https://key@v11-octo-download.jianying.com/video','https://v11-octo-download.jianying.com:8443/video']) assert.equal(mediaHostAllowed(new URL(url)),false,url)
  const source='https://v11-octo-download.jianying.com/video/result.mp4?download=true'
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(String(url),source)
    assert.equal(init.headers.get('authorization'),null)
    assert.equal(init.headers.get('x-disylab-media-authorization'),null)
    return new Response('video bytes',{headers:{'content-type':'video/mp4'}})
  })
  const response=await mediaRelay({request:new Request(`https://app.test/apiyi/media?url=${encodeURIComponent(source)}`,{headers:{'x-disylab-media-authorization':'Bearer local-test-key'}})})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),'*')
  assert.equal(await response.text(),'video bytes')
})

for (const host of ['pub-a98e4d27479c4297afc750e61fd14050.r2.dev', 'pub-ff594ec3a397435b94c6fdc09d2ff442.r2.dev', 'pub-036db8a645bc44729a9db7958383141b.r2.dev']) {
test(`HFSY public R2 preview images are relayed using the exact confirmed host ${host}`, async t => {
 const source=`https://${host}/images/preview.png?signature=keep%2Bthis%3D`
 assert.equal(mediaHostAllowed(new URL(source)),true)
 for(const invalid of [`https://${host}.attacker.test/image.png`,'https://other.r2.dev/image.png',`http://${host}/image.png`,`https://key@${host}/image.png`,`https://${host}:8443/image.png`])assert.equal(mediaHostAllowed(new URL(invalid)),false)
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(String(url),source)
  assert.equal(init.headers.get('authorization'),null)
  assert.equal(init.headers.get('cookie'),null)
  assert.equal(init.headers.get('x-disylab-media-authorization'),null)
  return new Response('preview',{headers:{'content-type':'image/png'}})
 })
 const response=await mediaRelay({request:new Request(`https://app.test/apiyi/media?url=${encodeURIComponent(source)}`,{headers:{authorization:'Bearer private-test',cookie:'private=test','x-disylab-media-authorization':'Bearer private-test'}})})
 assert.equal(response.status,200);assert.equal(await response.text(),'preview')
})
}

test('provider relay limits credentials to the configured vendor, route and method', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.minimaxi.com/v2/query/video_generation/task-123')
    assert.equal(init.headers.get('authorization'), 'Bearer test-only')
    assert.equal(init.headers.get('cookie'), null)
    assert.equal(init.redirect, 'error')
    return Response.json({ task: { id: 'task-123' } })
  })
  const response = await providerRelay({ request: new Request('https://app.test/provider/minimax/v2/query/video_generation/task-123', { headers: { authorization: 'Bearer test-only', cookie: 'local=secret' } }) })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal((await providerRelay({ request: new Request('https://app.test/provider/minimax/v1/files/delete', { method: 'POST' }) })).status, 404)
  assert.equal(upstream.mock.callCount(), 1)
})

test('Cloudflare media relay rejects a redirect to a non-approved host', async () => {
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/internal' } })
  }
  try {
    const response = await mediaRelay({ request: new Request('https://app.test/apiyi/media?url=https%3A%2F%2Fapi.apiyi.com%2Fresult.mp4') })
    assert.equal(response.status, 403)
    assert.equal(calls, 1)
  } finally { globalThis.fetch = originalFetch }
})

test('Cloudflare media relay rejects lookalike hosts without fetching', async () => {
  const originalFetch = globalThis.fetch
  let called = false
  globalThis.fetch = async () => { called = true; return new Response('unexpected') }
  try {
    const response = await mediaRelay({ request: new Request('https://app.test/apiyi/media?url=https%3A%2F%2Fapi.apiyi.com.attacker.test%2Fresult.png') })
    assert.equal(response.status, 403)
    assert.equal(called, false)
  } finally { globalThis.fetch = originalFetch }
})

test('Cloudflare media relay sends HFSY anti-hotlink and scoped authorization headers to aixinai', async () => {
  const originalFetch = globalThis.fetch
  let capturedHeaders
  globalThis.fetch = async (_url, init) => {
    capturedHeaders = new Headers(init.headers)
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'video/mp4' } })
  }
  try {
    const response = await mediaRelay({ request: new Request('https://app.test/apiyi/media?url=https%3A%2F%2Fcdn.aixinai.net%2Fresult.mp4', {
      headers: { 'x-disylab-media-authorization': 'Bearer hfsy-key' },
    }) })
    assert.equal(response.status, 200)
    assert.equal(capturedHeaders.get('authorization'), 'Bearer hfsy-key')
    assert.equal(capturedHeaders.get('referer'), 'https://www.hfsyapi.cn/')
    assert.match(capturedHeaders.get('accept'), /video/)
  } finally { globalThis.fetch = originalFetch }
})

test('Cloudflare media relay sends HFSY anti-hotlink headers to qixinai results', async () => {
  const originalFetch = globalThis.fetch
  let upstreamHeaders
  globalThis.fetch = async (_url, init) => {
    upstreamHeaders = new Headers(init.headers)
    return new Response('video', { headers: { 'content-type': 'video/mp4' } })
  }
  try {
    const response = await mediaRelay({ request: new Request('https://app.test/apiyi/media?url=https%3A%2F%2Fwww.qixinai.net%2Fresult.mp4') })
    assert.equal(response.status, 200)
    assert.equal(upstreamHeaders.get('referer'), 'https://www.hfsyapi.cn/')
    assert.equal(upstreamHeaders.get('origin'), 'https://www.hfsyapi.cn')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Cloudflare HFSY relay keeps the configured version path exactly once', async () => {
  const originalFetch = globalThis.fetch
  let capturedUrl = ''
  globalThis.fetch = async (url) => { capturedUrl = String(url); return Response.json({ data: [] }) }
  try {
    const response = await hfsyRelay({ request: new Request('https://app.test/hfsy/v1/models', {
      headers: { 'x-disylab-hfsy-base': 'https://apigo.hfsyapi.cn/v1', authorization: 'Bearer test' },
    }) })
    assert.equal(response.status, 200)
    assert.equal(capturedUrl, 'https://apigo.hfsyapi.cn/v1/models')
  } finally { globalThis.fetch = originalFetch }
})

test('Cloudflare HFSY relay only exposes documented root endpoints', async () => {
  const response = await hfsyRelay({ request: new Request('https://app.test/hfsy/__root__/api/user/self') })
  assert.equal(response.status, 400)
})

test('HFSY account relay preserves rate-limit cooldown and exposes it to browsers',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:429,headers:{'Retry-After':'73'}}))
 const response=await hfsyRelay({request:new Request('https://app.test/hfsy/__root__/api/usage/token/fund',{headers:{Authorization:'Bearer rate-limit-fixture'}})})
 assert.equal(response.status,429);assert.equal(await response.text(),'')
 assert.equal(response.headers.get('Retry-After'),'73')
 assert.match(response.headers.get('Access-Control-Expose-Headers'),/Retry-After/i)
 assert.equal(response.headers.get('Cache-Control'),'no-store')
})

test('web HFSY account routes require bearer auth and retain exact paths without caching', async t => {
 const seen=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{seen.push(String(url));assert.equal(init.headers.get('Authorization'),'Bearer account-test');assert.equal(init.headers.has('Cookie'),false);return Response.json({success:true,data:{balance:12.5}},{headers:{'Cache-Control':'public, max-age=3600'}})})
 for(const route of ['api/usage/token/','api/usage/token/fund','api/log/token','dashboard/billing/usage','dashboard/billing/subscription']) {
  const response=await hfsyRelay({request:new Request('https://app.test/hfsy/__root__/'+route,{headers:{'X-DisyLab-HFSY-Base':'https://www.hfsyapi.cn/v1',Authorization:'Bearer account-test',Cookie:'private=must-not-forward'}})})
  assert.equal(response.status,200,route);assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.equal(seen.at(-1),'https://www.hfsyapi.cn/'+route)
  const noAuth=await hfsyRelay({request:new Request('https://app.test/hfsy/__root__/'+route)})
  assert.equal(noAuth.status,401)
 }
 assert.equal(seen.length,5)
 for(const route of ['api/user/self','api/user','api/log','api/usage/token/fund/extra']) assert.equal((await hfsyRelay({request:new Request('https://app.test/hfsy/__root__/'+route)})).status,400)
 assert.equal((await hfsyRelay({request:new Request('https://app.test/hfsy/__root__/api/usage/token/fund',{method:'POST',headers:{Authorization:'Bearer account-test'}})})).status,400)
 assert.equal(seen.length,5)
})

test('HFSY currency status is public and account logs retain query parameters',async t=>{
 const seen=[];t.mock.method(globalThis,'fetch',async(url,init)=>{seen.push(String(url));return Response.json({success:true})})
 assert.equal((await hfsyRelay({request:new Request('https://app.test/hfsy/__root__/api/status')})).status,200)
 assert.equal((await hfsyRelay({request:new Request('https://app.test/hfsy/__root__/api/log/token?page=2&limit=20',{headers:{Authorization:'Bearer test'}})})).status,200)
 assert.equal(seen[1],'https://apigo.hfsyapi.cn/api/log/token?page=2&limit=20')
})

test('HFSY success-rate lookup is a public read-only relay route', async t => {
 const seen=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{seen.push([String(url),init.headers.get('authorization')]);return Response.json({success:true,data:{'sd-2-fast-480':100}})})
 const path='https://app.test/hfsy/__root__/api/pricing/success-rates'
 const response=await hfsyRelay({request:new Request(path)})
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{success:true,data:{'sd-2-fast-480':100}})
 assert.deepEqual(seen,[['https://apigo.hfsyapi.cn/api/pricing/success-rates',null]])
 assert.equal((await hfsyRelay({request:new Request(path,{method:'POST'})})).status,400)
})

test('HFSY relay forwards the official image hosting JSON to the trusted upload endpoint', async (t) => {
  const payload = JSON.stringify({ base64: 'iVBORw0KGgo=', mime_type: 'image/png', filename: 'test.png' })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'https://www.hfsyapi.cn/v1/files/image-upload')
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-key')
    assert.equal(await new Response(init.body).text(), payload)
    return Response.json({ success: true, data: { url: 'https://cdn.example.test/test.png' } })
  })
  const response = await hfsyRelay({ request: new Request('https://app.test/hfsy/v1/files/image-upload', {
    method: 'POST', headers: { 'x-disylab-hfsy-base': 'https://www.hfsyapi.cn/v1', authorization: 'Bearer test-key', 'content-type': 'application/json' }, body: payload,
  }) })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).data.url, 'https://cdn.example.test/test.png')
})

test('media relay streams the documented xAI video host without forwarding provider credentials', async (t) => {
  const source = 'https://vidgen.x.ai/xai-vidgen-bucket/video.mp4'
  const upstream = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), source)
    assert.equal(init.headers.get('authorization'), null)
    return new Response('full', {
      status: 206,
      headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-3/4' },
    })
  })
  const request = new Request(`https://app.test/apiyi/media?url=${encodeURIComponent(source)}`, {
    headers: { 'X-DisyLab-Media-Authorization': 'Bearer test-only' },
  })
  const response = await mediaRelay({ request })
  assert.equal(response.headers.get('content-range'), 'bytes 0-3/4')
  assert.equal(await response.text(), 'full')
  assert.equal(upstream.mock.callCount(), 1)
})

test('reference hosting validates audio bytes, supports range playback, and preserves expiring image/video links', async t => {
  const {onRequest}=await import('./hfsy/reference-assets.js'),objects=new Map()
  const env={HFSY_REFERENCE_ASSETS:{async put(key,value,{metadata,expirationTtl}){assert.equal(expirationTtl,14400);objects.set(key,{value,metadata})},async getWithMetadata(key){return objects.get(key)||{value:null}}}}
  t.mock.method(globalThis,'fetch',async()=>Response.json({data:[{id:'seed-audio-1.5'}]}))
  const body=Buffer.alloc(64);body.write('RIFF');body.write('WAVE',8)
  const url='https://fixture.pages.dev/hfsy/reference-assets',headers={authorization:'Bearer test-only-key','content-type':'audio/wav'}
  const uploaded=await onRequest({request:new Request(url,{method:'POST',headers,body}),env});assert.equal(uploaded.status,201)
  const source=(await uploaded.json()).url
  const head=await onRequest({request:new Request(source,{method:'HEAD'}),env});assert.equal(head.headers.get('content-type'),'audio/wav');assert.equal(head.headers.get('content-length'),'64')
  const part=await onRequest({request:new Request(source,{headers:{Range:'bytes=8-11'}}),env});assert.equal(part.status,206);assert.equal(await part.text(),'WAVE')
  const invalid=await onRequest({request:new Request(url,{method:'POST',headers,body:'actually an error page'}),env});assert.equal(invalid.status,415);assert.equal(objects.size,1)
  const tooLarge=await onRequest({request:new Request(url,{method:'POST',headers:{...headers,'content-length':String(25*1024*1024)},body}),env});assert.equal(tooLarge.status,413)
  for(const stored of objects.values())stored.metadata.expiresAt=Date.now()-1
  assert.equal((await onRequest({request:new Request(source),env})).status,404)
})
