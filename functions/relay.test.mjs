import test from 'node:test'
import assert from 'node:assert/strict'
import { onRequest as mediaRelay, mediaHostAllowed } from './apiyi/media.js'
import { onRequest as hfsyRelay } from './hfsy/[[path]].js'
import { onRequest as providerRelay } from './provider/[[path]].js'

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
