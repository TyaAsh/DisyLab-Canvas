import { createServer } from 'node:http'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

export const APP_URLS = ['https://disylab.pages.dev/', 'http://127.0.0.1:1420/', 'http://localhost:1420/', 'http://127.0.0.1:1421/']
const origins = new Set(APP_URLS.map(url => new URL(url).origin))
const writeCommands = new Set(['edit_canvas', 'import_asset'])
const generationCommands = new Set(['start_generation', 'cancel_task'])
const commands = new Set(['get_context', 'list_canvases', 'get_canvas', 'get_node', 'list_models', 'edit_canvas', 'start_generation', 'get_task', 'cancel_task', 'get_asset', 'import_asset'])
const secret = () => randomBytes(32).toString('base64url')
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b))
async function jsonBody(request, limit) {
  let size = 0
  const chunks = []
  for await (const chunk of request) { size += chunk.length; if (size > limit) throw new Error('Request too large'); chunks.push(chunk) }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export async function createBridge({ port = 0, timeout = 45_000, now = Date.now } = {}) {
  const tickets = new Map(), pending = new Map(), queue = []
  let session, polling, closed = false
  const failPending = message => {
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error(message)) }
    pending.clear(); queue.length = 0
    if (polling) { polling.reply(200, { commands: [] }); polling = undefined }
  }
  const server = createServer(async (request, response) => {
    const origin = request.headers.origin
    const reply = (status, body) => {
      if (response.writableEnded || response.destroyed) return
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin', ...(origin && origins.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}) })
      response.end(JSON.stringify(body))
    }
    try {
      // Check Host even without Origin; this service must never accept DNS rebinding.
      if (!/^127\.0\.0\.1:\d+$/.test(request.headers.host ?? '') || origin && !origins.has(origin)) return reply(403, { error: 'Origin or host not allowed' })
      if (request.method === 'OPTIONS') {
        response.writeHead(204, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Authorization,Content-Type', 'Access-Control-Allow-Private-Network': 'true', 'Vary': 'Origin', 'Access-Control-Max-Age': '600' }); return response.end()
      }
      const path = new URL(request.url, 'http://127.0.0.1').pathname
      if (path === '/health' && request.method === 'GET') return reply(200, { service: 'disylab-mcp', protocol: 1 })
      if (path === '/pair' && request.method === 'POST') {
        const body = await jsonBody(request, 16_384), ticket = tickets.get(body.code)
        if (!ticket || ticket.expires <= now() || ticket.origin !== origin) return reply(403, { error: '配对链接已失效，请在 Codex 中重新连接' })
        if (typeof body.projectId !== 'string' || !body.projectId || body.projectId.length > 160 || typeof body.canvasId !== 'string' || !body.canvasId || body.canvasId.length > 160) return reply(400, { error: '请先打开要授权的项目与画布' })
        tickets.delete(body.code); failPending('网页连接已更换，请重新查询当前画布')
        session = { token: secret(), origin, projectId: body.projectId, canvasId: body.canvasId, projectName: String(body.projectName ?? '').slice(0, 200), write: body.write === true, generate: body.generate === true, seen: now(), fresh: true }
        return reply(200, { token: session.token, projectId: session.projectId, write: session.write, generate: session.generate })
      }
      if (!session || session.origin !== origin || !equal(request.headers.authorization, `Bearer ${session.token}`)) return reply(401, { error: '连接已断开，请重新配对' })
      session.seen = now()
      if (path === '/disconnect' && request.method === 'POST') { session = undefined; failPending('网页已断开连接'); return reply(200, { disconnected: true }) }
      if (path === '/poll' && request.method === 'GET') {
        if (polling) return reply(409, { error: '同一连接只能由一个页面接收任务' })
        const take = () => queue.splice(0, 8).filter(command => pending.has(command.id))
        const batch = take()
        if (batch.length) return reply(200, { commands: batch })
        if (session.fresh) { session.fresh = false; return reply(200, { commands: [] }) }
        const timer = setTimeout(() => { if (polling?.response === response) { polling = undefined; reply(200, { commands: [] }) } }, 20_000)
        polling = { response, reply: (status, body) => { clearTimeout(timer); reply(status, body) }, take }
        response.on('close', () => { clearTimeout(timer); if (polling?.response === response) polling = undefined })
        return
      }
      if (path === '/reply' && request.method === 'POST') {
        const body = await jsonBody(request, 92 * 1024 ** 2), item = pending.get(body.id)
        if (item) { pending.delete(body.id); clearTimeout(item.timer); body.error ? item.reject(new Error(String(body.error).slice(0, 2000))) : item.resolve(body.result) }
        return reply(200, { received: true })
      }
      reply(404, { error: 'Not found' })
    } catch (error) { reply(400, { error: error instanceof Error ? error.message : 'Invalid request' }) }
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    baseUrl,
    pairing(appUrl) {
      if (!APP_URLS.includes(appUrl)) throw new Error('请从当前 DisyLab 页面的 MCP 连接设置复制连接指令，使用其中的 app_url；不能省略地址或猜测站点。')
      for (const [code, ticket] of tickets) if (ticket.expires <= now()) tickets.delete(code)
      if (tickets.size >= 10) tickets.delete(tickets.keys().next().value)
      const code = secret(), expires = now() + 5 * 60_000
      tickets.set(code, { origin: new URL(appUrl).origin, expires })
      const fragment = Buffer.from(JSON.stringify({ port: server.address().port, code })).toString('base64url')
      return { url: `${appUrl}#disylab-mcp=${fragment}`, expiresAt: new Date(expires).toISOString() }
    },
    status() { return { connected: !!session && now() - session.seen < 35_000, projectId: session?.projectId, projectName: session?.projectName, permissions: session ? { read: true, write: session.write, generate: session.generate } : undefined } },
    async call(command, args = {}) {
      if (closed || !session || now() - session.seen >= 35_000) throw new Error('DisyLab 网页尚未连接。请先调用 disylab_connect，打开返回链接并授权当前项目。')
      if (!commands.has(command)) throw new Error('Unsupported command')
      if (pending.size >= 64) throw new Error('等待网页处理的指令过多，请稍后再试')
      if (writeCommands.has(command) && !session.write) throw new Error('当前项目未授权修改画布')
      if (generationCommands.has(command) && !session.generate) throw new Error('当前项目未授权生成任务')
      const id = randomUUID(), envelope = { id, command, args, projectId: session.projectId, permissions: { write: session.write, generate: session.generate }, issuedAt: now(), expiresAt: now() + timeout }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); const index = queue.findIndex(item => item.id === id); if (index >= 0) queue.splice(index, 1); reject(new Error('网页响应超时。付费任务请用相同 operation_id 查询或重试，不能换编号重复提交。')) }, timeout)
        pending.set(id, { resolve, reject, timer }); queue.push(envelope)
        if (polling) { const active = polling; polling = undefined; active.reply(200, { commands: active.take() }) }
      })
    },
    async close() { closed = true; failPending('MCP 服务已关闭'); session = undefined; server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) },
  }
}
