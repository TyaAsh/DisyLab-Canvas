export type DeliveryEntry = { name: string; blob: Blob }
const encoder = new TextEncoder()
const crcTable = Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})
async function crc32(blob: Blob) {
  let value = 0xffffffff
  const reader = blob.stream().getReader()
  try {
    while (true) {
      const { value: bytes, done } = await reader.read()
      if (done) break
      for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8)
    }
  } finally { reader.releaseLock() }
  return (value ^ 0xffffffff) >>> 0
}
export function deliveryName(name: string) {
  const safe = name.normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/^\.+/, '').trim() || 'untitled'
  const extension = safe.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? ''
  return safe.length > 160 ? safe.slice(0, 160 - extension.length) + extension : safe
}
/** Store-only ZIP: preserves original media bytes, UTF-8 names and checksums. */
export async function deliveryZip(entries: DeliveryEntry[]) {
  if (entries.length > 65535) throw new Error('交付文件过多')
  const files: BlobPart[] = [], central: BlobPart[] = [], used = new Set<string>()
  let offset = 0, centralSize = 0
  for (const entry of entries) {
    const name = deliveryName(entry.name)
    if (used.has(name)) throw new Error(`交付文件重名：${name}`)
    used.add(name)
    const encoded = encoder.encode(name)
    const size = entry.blob.size
    if (size + offset > 0xffffffff) throw new Error('交付包超过 ZIP 支持大小，请分批下载')
    const checksum = await crc32(entry.blob)
    const header = new Uint8Array(30 + encoded.length), h = new DataView(header.buffer)
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true)
    h.setUint16(12, 33, true); h.setUint32(14, checksum, true); h.setUint32(18, size, true); h.setUint32(22, size, true)
    h.setUint16(26, encoded.length, true); header.set(encoded, 30)
    const directory = new Uint8Array(46 + encoded.length), d = new DataView(directory.buffer)
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true)
    d.setUint16(14, 33, true); d.setUint32(16, checksum, true); d.setUint32(20, size, true); d.setUint32(24, size, true)
    d.setUint16(28, encoded.length, true); d.setUint32(42, offset, true); directory.set(encoded, 46)
    files.push(header, entry.blob); central.push(directory)
    offset += header.length + size; centralSize += directory.length
  }
  if (offset + centralSize + 22 > 0xffffffff) throw new Error('交付包过大，请分批下载')
  const end = new Uint8Array(22), e = new DataView(end.buffer)
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true)
  e.setUint32(12, centralSize, true); e.setUint32(16, offset, true)
  return new Blob([...files, ...central, end], { type: 'application/zip' })
}
