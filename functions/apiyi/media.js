const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,X-DisyLab-Media-Authorization',
}

export function mediaHostAllowed(url) {
  return url.protocol === 'https:'
    && !url.username && !url.password && !url.port
    && (/(?:^|\.)apiyi\.com$|(?:^|\.)volces\.com$|(?:^|\.)aliyuncs\.com$|(?:^|\.)visionary\.beer$|(?:^|\.)aixinai\.net$|(?:^|\.)gptgod\.online$|(?:^|\.)gptgod\.com$|^www\.qixinai\.net$|^file\.hfsyapi\.cn$|^file[1-9]\d?\.aitohumanize\.com$/i.test(url.hostname)
      || ['vidgen.x.ai', 'veo-video.gptkey.asia'].includes(url.hostname)
      || /^v\d+-octo-download\.jianying\.com$/i.test(url.hostname)
      || /^v\d+-dreamnia\.jimeng\.com$/i.test(url.hostname)
      || url.hostname === '38c0cdaab27ccdf82263188fbcf94809.r2.cloudflarestorage.com'
      || ['pub-a98e4d27479c4297afc750e61fd14050.r2.dev', 'pub-ff594ec3a397435b94c6fdc09d2ff442.r2.dev', 'pub-036db8a645bc44729a9db7958383141b.r2.dev'].includes(url.hostname)
      || (url.hostname === '8899c23401e9d8eb6bf66cf5e6a08877.r2.cloudflarestorage.com' && url.pathname.startsWith('/video/')))
}

export async function onRequest({ request }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (request.method !== 'GET') return new Response('method not allowed', { status: 405, headers: CORS })
  const target = new URL(request.url).searchParams.get('url') || ''
  let current
  try { current = new URL(target) } catch { return new Response('invalid media url', { status: 400, headers: CORS }) }

  try {
    let upstream
    for (let redirects = 0; redirects <= 5; redirects += 1) {
      if (!mediaHostAllowed(current)) return new Response('media host not allowed', { status: 403, headers: CORS })
      const headers = new Headers({
        'Accept-Encoding': 'identity',
        Accept: 'video/*,image/*,application/octet-stream;q=0.9,*/*;q=0.5',
      })
      if (/(?:^|\.)aixinai\.net$|^www\.qixinai\.net$/i.test(current.hostname)) {
        headers.set('Referer', 'https://www.hfsyapi.cn/')
        headers.set('Origin', 'https://www.hfsyapi.cn')
        headers.set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36')
        const authorization = request.headers.get('x-disylab-media-authorization')
        if (authorization?.startsWith('Bearer ')) headers.set('Authorization', authorization)
      }
      if (/^v\d+-dreamnia\.jimeng\.com$/i.test(current.hostname)) {
        headers.set('Referer', 'https://jimeng.jianying.com/')
        headers.set('Origin', 'https://jimeng.jianying.com')
        headers.set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36')
      }
      upstream = await fetch(current, { headers, redirect: 'manual' })
      if (![301, 302, 303, 307, 308].includes(upstream.status)) break
      const location = upstream.headers.get('location')
      if (!location || redirects === 5) return new Response('invalid media redirect', { status: 502, headers: CORS })
      current = new URL(location, current)
    }
    if (!upstream) return new Response('media upstream connection failed', { status: 502, headers: CORS })
    const headers = new Headers(CORS)
    headers.set('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'")
    headers.set('X-Content-Type-Options', 'nosniff')
    for (const name of ['content-type', 'content-length', 'content-range', 'cache-control', 'etag', 'last-modified']) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }
    if (upstream.status === 401 || upstream.status === 403) headers.set('x-disylab-media-error', 'upstream-forbidden')
    headers.set('x-disylab-media-host', current.hostname)
    return new Response(upstream.body, { status: upstream.status, headers })
  } catch {
    return new Response('media upstream connection failed', { status: 502, headers: CORS })
  }
}
