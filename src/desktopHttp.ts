import { nativeFileUrl, nativeInvoke, rememberNativeBlob, storeNativeBlob } from './desktopNative'
type Event = { type: 'headers' | 'chunk' | 'file' | 'done' | 'error'; status?: number; headers?: Record<string, string>; data?: string; path?: string; id?: string; blobId?: string; message?: string }

export async function desktopProviderFetch(url: URL, init?: RequestInit): Promise<Response> {
  init?.signal?.throwIfAborted()
  const { Channel } = await import('@tauri-apps/api/core')
  const channel = new Channel<Event>(), id = crypto.randomUUID()
  const headers = Object.fromEntries(new Headers(init?.headers))
  const payload: Record<string, unknown> = { id, url: url.href, method: init?.method ?? 'GET', headers }
  const body = init?.body
  if (typeof body === 'string') payload.bodyText = body
  else if (body instanceof Blob) payload.bodyBlob = (await storeNativeBlob(body)).__disylab_blob__
  else if (body instanceof FormData) {
    payload.form = await Promise.all([...body].map(async ([name, value]) => typeof value === 'string' ? { name, value } : { name, blob: (await storeNativeBlob(value)).__disylab_blob__, fileName: value.name }))
    delete headers['content-type']
  } else if (body) payload.bodyBlob = (await storeNativeBlob(await new Response(body).blob())).__disylab_blob__
  init?.signal?.throwIfAborted()
  return new Promise<Response>((resolve, reject) => {
    let delivered = false, stream: ReadableStreamDefaultController<Uint8Array> | undefined
    const cleanup = () => init?.signal?.removeEventListener('abort', cancel)
    const cancel = () => { void nativeInvoke('native_http_cancel', { id }).catch(() => undefined); const error = init?.signal?.reason ?? new DOMException('已取消', 'AbortError'); if (!delivered) reject(error); else { try { stream?.error(error) } catch { /* closed */ } } cleanup() }
    const fail = (reason: unknown) => { const error = reason instanceof Error ? reason : new Error(String(reason)); if (!delivered) reject(error); else { try { stream?.error(error) } catch { /* closed */ } } cleanup() }
    init?.signal?.addEventListener('abort', cancel, { once: true })
    channel.onmessage = async event => {
      try {
        if (event.type === 'headers') {
          const readable = new ReadableStream<Uint8Array>({ start(controller) { stream = controller }, cancel() { cancel() } })
          delivered = true; resolve(new Response(readable, { status: event.status, headers: event.headers }))
        } else if (event.type === 'chunk') {
          stream?.enqueue(Uint8Array.from(atob(event.data ?? ''), character => character.charCodeAt(0)))
        } else if (event.type === 'done') { stream?.close(); cleanup() }
        else if (event.type === 'error') fail(new Error(event.message || '原生网络请求失败'))
        else if (event.type === 'file') {
          const responseHeaders = new Headers(event.headers)
          if (event.blobId) responseHeaders.set('x-disylab-native-blob-id', event.blobId)
          const release = () => { cleanup(); if (event.id) void nativeInvoke('native_http_release', { id: event.id }).catch(() => undefined) }
          if ([204, 205, 304].includes(event.status ?? 200)) { delivered = true; resolve(new Response(null, { status: event.status, headers: responseHeaders })); release(); return }
          const file = await fetch(await nativeFileUrl(event.path!), { signal: init?.signal })
          if (!file.ok || !file.body) throw new Error('无法读取本机下载结果')
          const reader = file.body.getReader()
          const readable = new ReadableStream<Uint8Array>({ async pull(controller) { try { const item = await reader.read(); if (item.done) { controller.close(); release() } else controller.enqueue(item.value) } catch (error) { controller.error(error); release() } }, async cancel() { await reader.cancel(); release() } })
          const response = new Response(readable, { status: event.status, headers: responseHeaders })
          const original = response.blob.bind(response)
          response.blob = async () => { const blob = await original(); if (event.blobId) rememberNativeBlob(blob, event.blobId); return blob }
          delivered = true; resolve(response)
        }
      } catch (error) { fail(error) }
    }
    void nativeInvoke('native_http_request', { request: payload, channel }).catch(fail)
  })
}
