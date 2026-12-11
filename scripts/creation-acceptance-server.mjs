// Optional local acceptance fixture. No upstream access and no real credentials.
// Run: node scripts/creation-acceptance-server.mjs
import http from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
const attempts = new Map()
const delayMs = Number(process.env.CREATION_ACCEPTANCE_DELAY_MS || 1200)
const models = ['gpt-4.1', 'claude-sonnet-4-6', 'gpt-image-1', 'flux-test-image']
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,x-api-key,api-key,x-goog-api-key,anthropic-version')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
  if (req.url === '/fixture') { res.setHeader('Content-Type', 'text/html;charset=utf-8'); res.end(await readFile(new URL('./creation-video-fixture.html', import.meta.url))); return }
  if (req.url === '/fixture-clip' && req.method === 'POST') {
    const chunks = []; let size = 0
    for await (const chunk of req) { size += chunk.length; if (size > 10_000_000) { res.writeHead(413); res.end(); return }; chunks.push(chunk) }
    await writeFile(new URL('../.local/acceptance-clip.webm', import.meta.url), Buffer.concat(chunks)); res.end('saved'); return
  }
  if (req.url === '/clip.webm') { res.setHeader('Content-Type', 'video/webm'); res.end(await readFile(new URL('../.local/acceptance-clip.webm', import.meta.url))); return }
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/v1/models') { res.end(JSON.stringify({ data: models.map(id => ({ id, object: 'model' })) })); return }
  if (req.url === '/attempts') { res.end(JSON.stringify(Object.fromEntries(attempts))); return }
  if (req.method !== 'POST' || !['/v1/chat/completions', '/v1/images/generations'].includes(req.url)) { res.writeHead(404); res.end('{}'); return }
  let raw = ''
  for await (const chunk of req) { raw += chunk; if (raw.length > 2_000_000) { res.writeHead(413); res.end('{}'); return } }
  let body
  try { body = JSON.parse(raw) } catch { res.writeHead(400); res.end('{}'); return }
  const count = (attempts.get(body.model) ?? 0) + 1
  attempts.set(body.model, count)
  console.log(JSON.stringify({ model: body.model, attempt: count, endpoint: req.url }))
  await new Promise(resolve => setTimeout(resolve, delayMs))
  if (body.model === 'claude-sonnet-4-6' && count === 1) { res.writeHead(400); res.end(JSON.stringify({ error: { message: 'Acceptance fixture: first candidate attempt fails; retry it explicitly.' } })); return }
  if (req.url.includes('/images/')) { res.end(JSON.stringify({ data: [{ url: `data:image/png;base64,${png}` }] })); return }
  const content = /image/.test(body.model) ? `![Local acceptance](data:image/png;base64,${png})` : `本地验收结果：${body.model}，第 ${count} 次请求。成功项不应被失败项重试。`
  if (body.stream) {
    res.setHeader('Content-Type', 'text/event-stream')
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`)
  } else res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }))
})
server.listen(1431, '127.0.0.1', () => console.log('Local acceptance API: http://127.0.0.1:1431/v1'))
