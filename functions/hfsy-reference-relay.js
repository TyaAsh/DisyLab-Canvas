const UPSTREAM = 'https://disylab-hfsy-media.pages.dev/hfsy/reference-assets'

/** Same-origin upload bridge. The destination is fixed; this never submits a model task. */
export async function onRequest({ request }) {
  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 })
  const type = request.headers.get('content-type') || ''
  if (!/^(?:image\/(?:png|jpeg|webp|gif)|video\/(?:mp4|quicktime))$/.test(type)) return new Response('unsupported media type', { status: 415 })
  const headers = new Headers({ 'Content-Type': type })
  for (const key of ['authorization', 'x-disylab-hfsy-base']) {
    const value = request.headers.get(key)
    if (value) headers.set(key, value)
  }
  try {
    const response = await fetch(UPSTREAM, { method: 'POST', headers, body: request.body, duplex: 'half', redirect: 'error', signal: AbortSignal.timeout(55_000) })
    return new Response(response.body, { status: response.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ error: { message: '参考素材上传通道暂不可用，原文件仍保留，可重试上传。' } }, { status: 502 })
  }
}
