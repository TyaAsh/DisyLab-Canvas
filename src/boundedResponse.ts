/** Read a response with a byte limit, including when Content-Length is absent. */
export async function limitedBody(response: Response, limit: number, signal?: AbortSignal) {
  if (!response.body || Number(response.headers.get('content-length')) > limit) {
    void response.body?.cancel()
    throw new Error('文件过大或内容不可读，请保存到本地后导入')
  }
  let bytes = 0
  return response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, controller) {
    signal?.throwIfAborted()
    bytes += chunk.byteLength
    if (bytes > limit) throw new Error('文件过大，请保存到本地后导入')
    controller.enqueue(chunk)
  } }))
}
