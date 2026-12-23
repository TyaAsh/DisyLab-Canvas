/*!
 * Copyright (c) 2026 DisyLab. All rights reserved.
 * Proprietary source-available software under LicenseRef-DisyLab-Proprietary.
 * Unauthorized commercial use, redistribution, white-labeling, relicensing,
 * or removal of this copyright notice is prohibited.
 * Repository: https://github.com/TyaAsh/DisyLab-Canvas
 * SPDX-FileCopyrightText: 2026 DisyLab
 * SPDX-License-Identifier: LicenseRef-DisyLab-Proprietary
 */
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { onRequestGet as serveToolboxMedia } from './functions/toolbox/media.js'
import { onRequest as relayProvider } from './functions/provider/[[path]].js'
import { mediaHostAllowed } from './functions/apiyi/media.js'
import { readMediaWithFallback } from './scripts/mediaRelayTransport.ts'

const rightsBanner = '/*! DisyLab v2.0.0 | Copyright (c) 2026 DisyLab. All rights reserved. | LicenseRef-DisyLab-Proprietary | ash::tya origin build | Unauthorized commercial use, redistribution, white-labeling, relicensing, or removal of this notice is prohibited. | Repository: https://github.com/TyaAsh/DisyLab-Canvas */'

const localProxyUrl = new URL(process.env.DISYLAB_HTTPS_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || 'http://127.0.0.1:7890')

function localProxyIsAvailable() {
  return new Promise<boolean>((resolve) => {
    const socket = net.connect(Number(localProxyUrl.port || 80), localProxyUrl.hostname)
    const finish = (available: boolean) => {
      socket.destroy()
      resolve(available)
    }
    socket.setTimeout(250)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

function requestThroughLocalProxy(target: URL, method: string, headers: Headers, body?: Buffer, signal?: AbortSignal) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const connect = http.request({
      hostname: localProxyUrl.hostname,
      port: Number(localProxyUrl.port || 80),
      method: 'CONNECT',
      path: `${target.hostname}:${target.port || 443}`,
      signal,
    })
    connect.once('connect', (connectResponse, socket, head) => {
      if (connectResponse.statusCode !== 200) {
        socket.destroy()
        reject(new Error(`本地代理 CONNECT 返回 ${connectResponse.statusCode ?? '未知状态'}`))
        return
      }
      if (head.length) socket.unshift(head)
      const secureSocket = tls.connect({ socket, servername: target.hostname })
      const cancel = () => secureSocket.destroy(new Error('媒体下载已取消'))
      signal?.addEventListener('abort', cancel, { once: true })
      secureSocket.once('close', () => signal?.removeEventListener('abort', cancel))
      if (signal?.aborted) cancel()
      secureSocket.once('secureConnect', () => {
        const agent = new https.Agent({ keepAlive: false })
        agent.createConnection = () => secureSocket
        const upstreamRequest = https.request({
          hostname: target.hostname,
          port: target.port || 443,
          path: `${target.pathname}${target.search}`,
          method,
          headers: Object.fromEntries(headers.entries()),
          agent,
          signal,
        }, (upstreamResponse) => {
          const chunks: Buffer[] = []
          upstreamResponse.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
          upstreamResponse.on('end', () => resolve({
            status: upstreamResponse.statusCode ?? 502,
            headers: upstreamResponse.headers,
            body: Buffer.concat(chunks),
          }))
          upstreamResponse.on('error', reject)
        })
        upstreamRequest.on('error', reject)
        if (body?.length) upstreamRequest.write(body)
        upstreamRequest.end()
      })
      secureSocket.once('error', reject)
    })
    connect.once('error', reject)
    connect.end()
  })
}
const disyLabRightsBannerPlugin: Plugin = {
  name: 'disylab-rights-banner',
  enforce: 'post',
  generateBundle(_options, bundle) {
    Object.values(bundle).forEach((output) => {
      if (output.type === 'chunk') output.code = `${rightsBanner}\n${output.code}`
      else if (output.fileName.endsWith('.css') && typeof output.source === 'string') {
        output.source = `${rightsBanner}\n${output.source}`
      }
    })
  },
}

// Seedance returns a short-lived CDN URL. Those media hosts do not reliably
// expose CORS headers, so download the completed file through the same-origin
// dev server just like the submit/poll requests.
const apiYiMediaRelayPlugin: Plugin = {
  name: 'apiyi-media-relay',
  configureServer(server) {
    const readBody = (request: import('node:http').IncomingMessage) => new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
      request.on('end', () => resolve(Buffer.concat(chunks)))
      request.on('error', reject)
    })
    const installGatewayRelay = (prefix: string) => {
      server.middlewares.use(prefix, async (request, response, next) => {
        if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(request.method ?? '')) return next()
        try {
          const upstreamPath = (request.url || '/').replace(new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), '') || '/'
          const requestedOrigin = String(request.headers['x-disylab-apiyi-origin'] ?? '').trim()
          const requestedHost = requestedOrigin ? new URL(requestedOrigin).hostname.toLowerCase() : 'api.apiyi.com'
          const allowedHosts = new Set(['api.apiyi.com', 'vip.apiyi.com', 'b.apiyi.com'])
          if (!allowedHosts.has(requestedHost)) {
            response.statusCode = 400
            response.setHeader('content-type', 'application/json')
            response.end(JSON.stringify({ error: { message: '不支持的 APIYI 上游节点' } }))
            return
          }
          const upstreamOrigin = `https://${requestedHost}`
          const headers = new Headers()
          for (const [name, value] of Object.entries(request.headers)) {
            if (['host', 'content-length', 'connection', 'x-disylab-apiyi-origin', 'x-disylab-apiyi-base'].includes(name.toLowerCase())) continue
            if (Array.isArray(value)) headers.set(name, value.join(', '))
            else if (value) headers.set(name, value)
          }
          // APIYI documents that this endpoint can advertise gzip while
          // returning an identity body. Buffering and stripping encoding keeps
          // the browser from failing before fetch() receives a Response.
          headers.set('Accept-Encoding', 'identity')
          const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await readBody(request)
          const target = new URL(upstreamPath, upstreamOrigin)
          const proxyAvailable = await localProxyIsAvailable()
          const upstream = proxyAvailable
            ? await requestThroughLocalProxy(target, request.method!, headers, body)
            : await fetch(target, { method: request.method, headers, body }).then(async (result) => ({
                status: result.status,
                headers: Object.fromEntries(result.headers.entries()),
                body: Buffer.from(await result.arrayBuffer()),
              }))
          response.statusCode = upstream.status
          const contentType = upstream.headers['content-type']
          if (contentType) response.setHeader('content-type', contentType)
          const requestId = upstream.headers['x-request-id'] || upstream.headers['x-shellapi-request-id']
          if (requestId) response.setHeader('x-request-id', requestId)
          response.setHeader('content-length', upstream.body.length)
          response.end(upstream.body)
        } catch (error) {
          response.statusCode = 502
          response.setHeader('content-type', 'application/json')
          response.setHeader('x-disylab-relay-error', 'upstream-fetch-failed')
          const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : ''
          response.end(JSON.stringify({ error: { message: `APIYI 上游连接失败：${error instanceof Error ? error.message : String(error)}${cause}` } }))
        }
      })
    }
    installGatewayRelay('/apiyi/seedance')
    installGatewayRelay('/apiyi/wan')
    installGatewayRelay('/apiyi/veo')
    installGatewayRelay('/apiyi/openai')
    server.middlewares.use('/hfsy-reference-relay', async (request, response, next) => {
      if (request.method !== 'POST') return next()
      try {
        const body = await readBody(request)
        if (body.length > 24 * 1024 * 1024) { response.statusCode = 413; response.end('reference too large'); return }
        const target = new URL('https://disylab-hfsy-media.pages.dev/hfsy/reference-assets')
        const headers = new Headers()
        for (const name of ['authorization', 'content-type', 'x-disylab-hfsy-base']) {
          const value = request.headers[name]
          if (typeof value === 'string') headers.set(name, value)
        }
        const result = await readMediaWithFallback(
          signal => fetch(target, { method: 'POST', headers, body, redirect: 'error', signal }).then(async r => ({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) })),
          async signal => { if (!await localProxyIsAvailable()) throw new Error('本地代理不可用'); return requestThroughLocalProxy(target, 'POST', headers, body, signal) },
          { timeoutMs: 55_000 },
        )
        response.statusCode = result.status; response.setHeader('content-type', 'application/json'); response.setHeader('cache-control', 'no-store'); response.end(result.body)
      } catch { response.statusCode = 502; response.end(JSON.stringify({ error: { message: '参考素材上传通道暂不可用，可重试上传。' } })) }
    })
    server.middlewares.use('/hfsy', async (request, response, next) => {
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(request.method ?? '')) return next()
      try {
        const requestedBase = String(request.headers['x-disylab-hfsy-base'] ?? 'https://apigo.hfsyapi.cn/v1')
        const base = new URL(requestedBase)
        const allowedHosts = new Set(['www.hfsyapi.cn', 'api.hfsyapi.cn', 'apigo.hfsyapi.cn'])
        if (base.protocol !== 'https:' || base.username || base.password || base.port || !allowedHosts.has(base.hostname.toLowerCase()) || !/^\/v1(?:beta)?(?:\/|$)/i.test(base.pathname)) {
          response.statusCode = 400
          response.end(JSON.stringify({ error: { message: '不支持的 HFSY 上游地址' } }))
          return
        }
        // `endpoint()` forwards `/hfsy/v1/...`; resolve relative to the
        // configured `/v1` or `/v1beta` base without duplicating that segment.
        const requestTarget = new URL(request.url || '/', 'http://localhost')
        const rawPath = requestTarget.pathname
          .replace(/^\/hfsy\/?/, '')
          .replace(/^\/+/, '')
        const rootCatalogRequest = request.method === 'GET' && rawPath === '__root__/api/pricing'
        const rootAccountRequest = request.method === 'GET' && new Set(['__root__/api/usage/token/fund', '__root__/api/usage/token/', '__root__/api/log/token', '__root__/api/status', '__root__/dashboard/billing/usage', '__root__/dashboard/billing/subscription']).has(rawPath)
        const rootUploadRequest = request.method === 'POST' && /^__root__\/pg\/creative-center\/(image|video)-upload$/.test(rawPath)
        if (rawPath.startsWith('__root__/') && !rootCatalogRequest && !rootAccountRequest && !rootUploadRequest) {
          response.statusCode = 400
          response.end(JSON.stringify({ error: { message: '不支持的 HFSY 公共目录路径' } }))
          return
        }
        if (rootAccountRequest && rawPath !== '__root__/api/status' && !/^Bearer\s+\S+$/i.test(String(request.headers.authorization ?? ''))) { response.statusCode = 401; response.setHeader('Cache-Control', 'no-store'); response.end(JSON.stringify({ error: { message: '请先连接 HFSY API' } })); return }
        const upstreamPath = rootCatalogRequest || rootAccountRequest || rootUploadRequest ? rawPath.replace(/^__root__\//, '') : rawPath.replace(/^v1(?:beta)?\//i, '')
        const headers = new Headers()
        for (const [name, value] of Object.entries(request.headers)) {
          if (['host', 'content-length', 'connection', 'cookie', 'x-disylab-hfsy-base'].includes(name.toLowerCase())) continue
          if (Array.isArray(value)) headers.set(name, value.join(', '))
          else if (value) headers.set(name, value)
        }
        headers.set('Accept-Encoding', 'identity')
        if (rootAccountRequest) {
          // Account endpoints use bearer auth. Browser page origins/referrers
          // are unrelated to this server-to-server request.
          headers.delete('origin'); headers.delete('referer')
          for (const name of [...headers.keys()]) if (name.startsWith('sec-fetch-')) headers.delete(name)
        }
        const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await readBody(request)
        const target = new URL(upstreamPath + requestTarget.search, rootCatalogRequest || rootAccountRequest || rootUploadRequest ? `${base.origin}/` : `${base.origin}${base.pathname.replace(/\/$/, '')}/`)
        if (rootAccountRequest || /^dashboard\/billing\//.test(upstreamPath)) response.setHeader('Cache-Control', 'no-store')
        const proxyAvailable = await localProxyIsAvailable()
        const readDirectAccount = async () => {
          try {
            const result = await fetch(target, { method: 'GET', headers, signal: AbortSignal.timeout(12_000), redirect: 'manual' })
            return { status: result.status, headers: Object.fromEntries(result.headers.entries()), body: Buffer.from(await result.arrayBuffer()) }
          } catch (error) {
            if (!proxyAvailable) throw error
            return requestThroughLocalProxy(target, 'GET', headers, undefined, AbortSignal.timeout(12_000))
          }
        }
        const upstream = rootAccountRequest ? await readDirectAccount() : upstreamPath === 'files/image-upload' && request.method === 'POST'
          ? await readMediaWithFallback(
            signal => fetch(target, { method: 'POST', headers, body, signal, redirect: 'error' }).then(async result => ({ status: result.status, headers: Object.fromEntries(result.headers), body: Buffer.from(await result.arrayBuffer()) })),
            async signal => { if (!proxyAvailable) throw new Error('本地代理不可用'); return requestThroughLocalProxy(target, 'POST', headers, body, signal) },
            { timeoutMs: 55_000 },
          ) : proxyAvailable
          ? await requestThroughLocalProxy(target, request.method!, headers, body)
          : await fetch(target, { method: request.method, headers, body }).then(async (result) => ({
              status: result.status,
              headers: Object.fromEntries(result.headers.entries()),
              body: Buffer.from(await result.arrayBuffer()),
            }))
        const output = upstream.body
        response.statusCode = upstream.status
        response.setHeader('content-type', upstream.headers['content-type'] || 'application/json')
        response.setHeader('content-length', output.length)
        if (upstream.headers['retry-after']) response.setHeader('Retry-After', upstream.headers['retry-after'])
        response.end(output)
      } catch (error) {
        response.statusCode = 502
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ error: { message: `HFSY 上游连接失败：${error instanceof Error ? error.message : String(error)}` } }))
      }
    })
    server.middlewares.use('/visionary', async (request, response, next) => {
      if (!['GET', 'POST', 'HEAD'].includes(request.method ?? '')) return next()
      try {
        const requestedBase = String(request.headers['x-disylab-visionary-base'] ?? 'https://api.visionary.beer/v1')
        const base = new URL(requestedBase)
        if (base.protocol !== 'https:' || !new Set(['visionary.beer', 'api.visionary.beer']).has(base.hostname.toLowerCase()) || base.username || base.password || base.port) {
          response.statusCode = 400
          response.end(JSON.stringify({ error: { message: '不支持的 Visionary 上游地址' } }))
          return
        }
        // Connect strips the mounted `/visionary` prefix but leaves a leading
        // slash. Remove it so URL resolution keeps the configured `/v1` base
        // instead of resetting to the provider origin root.
        const upstreamPath = (request.url || '/').replace(/^\/visionary\/?/, '').replace(/^\/+/, '')
        const target = new URL(upstreamPath, `${base.origin}${base.pathname.replace(/\/$/, '')}/`)
        const headers = new Headers()
        for (const [name, value] of Object.entries(request.headers)) {
          if (['host', 'content-length', 'connection', 'x-disylab-visionary-base'].includes(name.toLowerCase())) continue
          if (Array.isArray(value)) headers.set(name, value.join(', '))
          else if (value) headers.set(name, value)
        }
        headers.set('Accept-Encoding', 'identity')
        const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await readBody(request)
        const proxyAvailable = await localProxyIsAvailable()
        const upstream = proxyAvailable
          ? await requestThroughLocalProxy(target, request.method!, headers, body)
          : await fetch(target, { method: request.method, headers, body }).then(async (result) => ({
              status: result.status,
              headers: Object.fromEntries(result.headers.entries()),
              body: Buffer.from(await result.arrayBuffer()),
            }))
        response.statusCode = upstream.status
        for (const name of ['content-type', 'cache-control', 'x-request-id']) {
          const value = upstream.headers[name]
          if (value) response.setHeader(name, value)
        }
        response.setHeader('content-length', upstream.body.length)
        response.end(upstream.body)
      } catch {
        response.statusCode = 502
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ error: { message: 'Visionary 上游连接失败' } }))
      }
    })
    server.middlewares.use('/apiyi/media', async (request, response, next) => {
      if (request.method !== 'GET') return next()
      try {
        const target = new URL(request.url ?? '', 'http://localhost').searchParams.get('url')
        if (!target || !/^https:\/\//i.test(target)) {
          response.statusCode = 400
          response.end('invalid media url')
          return
        }
        let targetUrl = new URL(target)
        if (!mediaHostAllowed(targetUrl)) {
          response.statusCode = 403
          response.end('media host not allowed')
          return
        }
        let upstream: Awaited<ReturnType<typeof requestThroughLocalProxy>> | null = null
        for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
          const relayHeaders = new Headers({
            'Accept-Encoding': 'identity',
            Accept: 'video/*,image/*,application/octet-stream;q=0.9,*/*;q=0.5',
          })
          if (/(?:^|\.)aixinai\.net$|^www\.qixinai\.net$/i.test(targetUrl.hostname)) {
            relayHeaders.set('Referer', 'https://www.hfsyapi.cn/')
            relayHeaders.set('Origin', 'https://www.hfsyapi.cn')
            relayHeaders.set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36')
            const authorization = request.headers['x-disylab-media-authorization']
            const value = Array.isArray(authorization) ? authorization[0] : authorization
            if (value?.startsWith('Bearer ')) relayHeaders.set('Authorization', value)
          }
          if (/^v\d+-dreamnia\.jimeng\.com$/i.test(targetUrl.hostname)) {
            relayHeaders.set('Referer', 'https://jimeng.jianying.com/')
            relayHeaders.set('Origin', 'https://jimeng.jianying.com')
            relayHeaders.set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36')
          }
          const currentUpstream = await readMediaWithFallback(
            signal => fetch(targetUrl, { headers: relayHeaders, redirect: 'manual', signal }).then(async (result) => ({
                status: result.status,
                headers: Object.fromEntries(result.headers.entries()),
                body: Buffer.from(await result.arrayBuffer()),
              })),
            async signal => {
              if (!await localProxyIsAvailable()) throw new Error('本地代理不可用')
              return requestThroughLocalProxy(targetUrl, 'GET', relayHeaders, undefined, signal)
            },
            { timeoutMs: /\.(?:png|jpe?g|webp|gif|avif)$/i.test(targetUrl.pathname) ? 18_000 : 40_000 },
          )
          upstream = currentUpstream
          if (![301, 302, 303, 307, 308].includes(currentUpstream.status)) break
          const location = currentUpstream.headers.location
          if (!location || redirectCount === 5) throw new Error('media redirect limit exceeded')
          const redirected = new URL(Array.isArray(location) ? location[0] : location, targetUrl)
          if (!mediaHostAllowed(redirected)) throw new Error('redirected media host not allowed')
          targetUrl = redirected
        }
        if (!upstream) throw new Error('media upstream unavailable')
        response.statusCode = upstream.status
        response.setHeader('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'")
        response.setHeader('x-content-type-options', 'nosniff')
        const contentType = upstream.headers['content-type']
        if (contentType) response.setHeader('content-type', contentType)
        const contentLength = upstream.headers['content-length']
        if (contentLength) response.setHeader('content-length', contentLength)
        if (upstream.headers['content-range']) response.setHeader('content-range', upstream.headers['content-range'])
        if (upstream.status === 401 || upstream.status === 403) response.setHeader('x-disylab-media-error', 'upstream-forbidden')
        response.setHeader('x-disylab-media-host', targetUrl.hostname)
        response.setHeader('content-length', upstream.body.length)
        response.end(upstream.body)
      } catch (error) {
        response.statusCode = 502
        response.end(error instanceof Error ? error.message : String(error))
      }
    })
  },
}

export default defineConfig({
  optimizeDeps: { exclude: ['@disylab/i18n/jsx-runtime', '@disylab/i18n/jsx-dev-runtime'] },
  // React Flow must use the same React module instance as the application.
  // Without this, Vite's dependency optimizer can serve separate module
  // instances in development and trigger React's "Invalid hook call" error.
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: { '@disylab/i18n': fileURLToPath(new URL('./src/i18n', import.meta.url)) },
  },
  // A source-root import prevents the JSX runtime from being prebundled with
  // a second copy of the language store (which would require a page reload).
  plugins: [tailwindcss(), react({ jsxImportSource: '/src/i18n' }), disyLabRightsBannerPlugin, apiYiMediaRelayPlugin, {
    name: 'official-provider-relay',
    configureServer(server) {
      server.middlewares.use('/provider', async (req, res) => {
        const task = new AbortController()
        res.once('close', () => task.abort())
        const method = req.method ?? 'GET'
        try {
          const request = new Request(`http://127.0.0.1/provider${req.url || ''}`, {
            method,
            headers: Object.entries(req.headers).flatMap(([key, value]) => typeof value === 'string' ? [[key, value]] : []),
            signal: task.signal,
            ...(method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
          })
          const response = await relayProvider({ request })
          res.writeHead(response.status, Object.fromEntries(response.headers))
          if (response.body) await pipeline(Readable.fromWeb(response.body), res)
          else res.end()
        } catch {
          if (!res.headersSent) res.writeHead(502)
          res.end()
        }
      })
    },
  }, {
    name: 'toolbox-shared-media',
    configureServer(server) {
      server.middlewares.use('/toolbox/media', async (req, res, next) => {
        if (req.method !== 'GET') return next()
        const task = new AbortController()
        res.once('close', () => task.abort())
        try {
          const response = await serveToolboxMedia({ request: new Request(`http://127.0.0.1/toolbox/media${req.url || ''}`, { signal: task.signal }) })
          res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
          if (response.body) await pipeline(Readable.fromWeb(response.body), res)
          else res.end()
        } catch {
          if (!res.headersSent) res.writeHead(502)
          res.end()
        }
      })
    },
  }],
  server: {
    port: 1420,
    host: '127.0.0.1',
    strictPort: true,
  },
  build: {
    sourcemap: false,
    minify: true,
    cssMinify: true,
    reportCompressedSize: false,
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[hash].js',
        chunkFileNames: 'assets/[hash].js',
        assetFileNames: 'assets/[hash][extname]',
        manualChunks(id) {
          const moduleId = id.replaceAll('\\', '/')
          // Keep frequently changed canvas UI separate from stable service,
          // storage and skill code. These chunks can be cached independently
          // across Cloudflare Pages deployments.
          if (!moduleId.includes('/node_modules/')) {
            if (/\/src\/(?:imageApi|modelCatalog|providerLifecycle)\.(?:ts|tsx)$/.test(moduleId)) return 'provider-core'
            if (/\/src\/(?:localDb|workspaceBundle)\.(?:ts|tsx)$/.test(moduleId)) return 'storage-core'
            if (/\/src\/(?:skills|skill-ui)\//.test(moduleId)) return 'skills-core'
            return
          }
          if (moduleId.includes('/react/') || moduleId.includes('/react-dom/')) return 'react-vendor'
          if (moduleId.includes('/@xyflow/')) return 'canvas-vendor'
          if (moduleId.includes('/framer-motion/') || moduleId.includes('/gsap/') || moduleId.includes('/@gsap/')) return 'motion-vendor'
          if (moduleId.includes('/lucide-react/')) return 'ui-vendor'
          if (moduleId.includes('/pdf-lib/')) return 'pdf-vendor'
          if (moduleId.includes('/idb/')) return 'storage-vendor'
          if (moduleId.includes('/handlebars/')) return 'template-vendor'
          if (moduleId.includes('/zod/')) return 'validation-vendor'
        },
      },
    },
    // @xyflow's canvas runtime is intentionally kept as one stable cached
    // vendor chunk; flag application chunks above that practical boundary.
    chunkSizeWarningLimit: 650,
  },
})
