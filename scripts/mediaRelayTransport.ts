export type MediaRelayResponse = { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }
type MediaReader = (signal: AbortSignal) => Promise<MediaRelayResponse>

/** A listening local proxy is not proof that it can reach the media host. */
export async function readMediaWithFallback(direct: MediaReader, proxy: MediaReader, options: { timeoutMs?: number; fallbackDelayMs?: number } = {}) {
  const controller = new AbortController()
  let delayTimer: ReturnType<typeof setTimeout> | undefined
  let releaseDelay: (() => void) | undefined
  const timeout = setTimeout(() => controller.abort(new Error('媒体下载超时')), options.timeoutMs ?? 18_000)
  const receipts: MediaRelayResponse[] = []
  const read = async (reader: MediaReader) => {
    controller.signal.throwIfAborted()
    const result = await reader(controller.signal)
    receipts.push(result)
    // Redirects must still pass through the relay's host validation.
    if (result.status >= 400) throw new Error(`HTTP ${result.status}`)
    return result
  }
  let cancel: (() => void) | undefined
  try {
    const deadline = new Promise<never>((_, reject) => {
      cancel = () => reject(controller.signal.reason)
      controller.signal.addEventListener('abort', cancel, { once: true })
    })
    const delayedProxy = async () => {
      await new Promise<void>(resolve => {
        releaseDelay = resolve
        delayTimer = setTimeout(resolve, options.fallbackDelayMs ?? 1000)
      })
      return read(proxy)
    }
    return await Promise.race([
      Promise.any([read(direct), delayedProxy()]).catch(() => {
        if (receipts.length) return receipts[0]
        throw new Error('图片转发无法连接媒体服务器')
      }),
      deadline,
    ])
  } finally {
    clearTimeout(timeout)
    clearTimeout(delayTimer)
    if (cancel) controller.signal.removeEventListener('abort', cancel)
    controller.abort()
    releaseDelay?.()
  }
}
