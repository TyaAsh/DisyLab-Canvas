type NativeBlobInfo = { id: string; path: string; mime: string; size: number }
type BlobMarker = { __disylab_blob__: string; type: string; size: number }
const nativeBlobs = new WeakMap<Blob, BlobMarker>()
export function rememberNativeBlob(blob: Blob, id: string) { nativeBlobs.set(blob, { __disylab_blob__: id, type: blob.type, size: blob.size }) }

export async function nativeInvoke<T>(command: string, args?: Record<string, unknown> | Uint8Array, options?: { headers: Record<string, string> }) {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(command, args, options)
}
export async function nativeFileUrl(path: string) {
  const { convertFileSrc } = await import('@tauri-apps/api/core')
  return convertFileSrc(path)
}

export async function storeNativeBlob(blob: Blob): Promise<BlobMarker> {
  const known = nativeBlobs.get(blob)
  if (known) return known
  const id = await nativeInvoke<string>('native_blob_start', { mime: blob.type || 'application/octet-stream' })
  try {
    for (let offset = 0; offset < blob.size; offset += 4 * 1024 * 1024) {
      const bytes = new Uint8Array(await blob.slice(offset, offset + 4 * 1024 * 1024).arrayBuffer())
      await nativeInvoke('native_blob_chunk', bytes, { headers: { 'x-disy-blob': id } })
    }
    const info = await nativeInvoke<NativeBlobInfo>('native_blob_finish', { id, commit: true })
    const marker = { __disylab_blob__: info.id, type: info.mime, size: info.size }
    nativeBlobs.set(blob, marker)
    return marker
  } catch (error) {
    await nativeInvoke('native_blob_finish', { id, commit: false }).catch(() => undefined)
    throw error
  }
}

export async function encodeNativeValue(value: unknown): Promise<unknown> {
  if (value instanceof Blob) return storeNativeBlob(value)
  if (Array.isArray(value)) return Promise.all(value.map(encodeNativeValue))
  if (!value || typeof value !== 'object') return value
  if (value instanceof Date) return value.toISOString()
  const entries = await Promise.all(Object.entries(value).filter(([, child]) => child !== undefined).map(async ([key, child]) => [key, await encodeNativeValue(child)]))
  return Object.fromEntries(entries)
}

/** Used only by the inventory/cleanup transaction; it never becomes a display/export blob. */
class InventoryBlob extends Blob {
  constructor(private readonly storedSize: number, type: string) { super([], { type }) }
  override get size() { return this.storedSize }
  override arrayBuffer(): Promise<ArrayBuffer> { return Promise.reject(new Error('请通过素材记录读取原文件')) }
}

export async function decodeNativeValue(value: unknown, metadataOnly = false): Promise<unknown> {
  if (Array.isArray(value)) return Promise.all(value.map(item => decodeNativeValue(item, metadataOnly)))
  if (!value || typeof value !== 'object') return value
  const object = value as Record<string, unknown>
  if (typeof object.__disylab_blob__ === 'string') {
    const marker = object as unknown as BlobMarker
    if (metadataOnly) return new InventoryBlob(marker.size, marker.type)
    const info = await nativeInvoke<NativeBlobInfo>('native_blob_info', { id: marker.__disylab_blob__ })
    const response = await fetch(await nativeFileUrl(info.path))
    if (!response.ok) throw new Error('无法读取本机原素材')
    const blob = new Blob([await response.blob()], { type: marker.type || info.mime })
    nativeBlobs.set(blob, marker)
    return blob
  }
  return Object.fromEntries(await Promise.all(Object.entries(object).map(async ([key, item]) => [key, await decodeNativeValue(item, metadataOnly)])))
}

export async function nativeHistoryUrls(ids: string[]): Promise<Map<string, string>> {
  const paths = await nativeInvoke<Record<string, string>>('native_history_paths', { ids })
  return new Map(await Promise.all(Object.entries(paths).map(async ([id, path]) => [id, await nativeFileUrl(path)] as const)))
}
export async function nativeImageThumbnail(mediaId: string) {
  return nativeFileUrl(await nativeInvoke<string>('native_history_thumbnail', { mediaId }))
}
export async function nativeVideoPoster(mediaId: string) {
  return nativeFileUrl(await nativeInvoke<string>('native_video_poster', { mediaId }))
}
