import { recreationFrameTimes, selectRecreationFrames, type RecreationFrame } from './videoRecreation'
import { recreationOutputTime, recreationStoryboardLayout } from './videoRecreationWhole'

/** Decode locally; never send the original file or audio to an analysis service. */
export async function withRecreationVideo<T>(blob: Blob, signal: AbortSignal, run: (video: HTMLVideoElement, seek: (time: number) => Promise<void>) => Promise<T>) {
  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.muted = true; video.playsInline = true; video.preload = 'auto'
  const wait = (event: 'loadeddata' | 'seeked', start: () => void) => new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const cleanup = () => { clearTimeout(timer); video.removeEventListener(event, ready); video.removeEventListener('error', failed); signal.removeEventListener('abort', abort) }
    const ready = () => { cleanup(); resolve() }
    const failed = () => { cleanup(); reject(new Error('无法解码视频，请上传可播放的 MP4 或 WebM。')) }
    const abort = () => { cleanup(); reject(signal.reason) }
    const timer = setTimeout(() => { cleanup(); reject(new Error('读取视频超时，请使用本地视频文件。')) }, 20000)
    video.addEventListener(event, ready, { once: true }); video.addEventListener('error', failed, { once: true }); signal.addEventListener('abort', abort, { once: true })
    start()
  })
  try {
    await wait('loadeddata', () => { video.src = url; video.load() })
    if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration)) throw new Error('无法读取原片尺寸或时长。')
    return await run(video, time => Math.abs(video.currentTime - time) < .001 ? Promise.resolve() : wait('seeked', () => { video.currentTime = time }))
  } finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url) }
}

export function recreationVideoFrame(video: HTMLVideoElement, width = 768) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(width, video.videoWidth)
  canvas.height = Math.max(1, Math.round(canvas.width * video.videoHeight / video.videoWidth))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('无法创建视频抽帧画布。')
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  return { canvas, context }
}

export async function sampleRecreationVideo(blob: Blob, signal: AbortSignal, progress: (value: number) => void) {
  return withRecreationVideo(blob, signal, async (video, seek) => {
    const times = recreationFrameTimes(video.duration)
    const frames: RecreationFrame[] = []
    let previous: Uint8ClampedArray | undefined
    for (const [index, time] of times.entries()) {
      signal.throwIfAborted()
      await seek(time)
      const { canvas, context } = recreationVideoFrame(video, 384)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      let change = 0
      if (previous) for (let i = 0; i < pixels.length; i += 16) change += Math.abs(pixels[i] - previous[i]) + Math.abs(pixels[i + 1] - previous[i + 1]) + Math.abs(pixels[i + 2] - previous[i + 2])
      frames.push({ time, image: canvas.toDataURL('image/jpeg', .75), change: change / pixels.length })
      previous = pixels
      progress((index + 1) / times.length * 100)
    }
    return { metadata: { seconds: video.duration, width: video.videoWidth, height: video.videoHeight, bytes: blob.size, type: blob.type }, frames: selectRecreationFrames(frames) }
  })
}

/** A single storyboard reference preserves reviewed frames without generating separate video clips. */
export async function recreationStoryboard(draft: import('./videoRecreation').RecreationDraft, load: (id: string) => Promise<Blob>, signal: AbortSignal) {
  if (!draft.plan?.shots.length) throw new Error('请先确认复刻方案。')
  const { columns, width, height } = recreationStoryboardLayout(draft.plan.shots.length)
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
  const context = canvas.getContext('2d'); if (!context) throw new Error('无法读取整体预览画面。')
  context.fillStyle = '#181818'; context.fillRect(0, 0, canvas.width, canvas.height)
  for (const [index, shot] of draft.plan.shots.entries()) {
    signal.throwIfAborted()
    const asset = draft.keyframes[shot.id]
    if (!asset?.mediaId) throw new Error(`画面 ${index + 1} 尚未确认。`)
    const image = await createImageBitmap(await load(asset.mediaId))
    try {
      const x = index % columns * 512, y = Math.floor(index / columns) * 330, scale = Math.min(488 / image.width, 280 / image.height)
      context.drawImage(image, x + 12 + (488 - image.width * scale) / 2, y + 36 + (280 - image.height * scale) / 2, image.width * scale, image.height * scale)
      context.fillStyle = '#fff'; context.font = '16px sans-serif'; context.fillText(`${index + 1} | ${recreationOutputTime(draft, shot.start).toFixed(2)}s – ${recreationOutputTime(draft, shot.end).toFixed(2)}s`, x + 12, y + 24)
    } finally { image.close() }
  }
  return canvas.toDataURL('image/jpeg', .9)
}
