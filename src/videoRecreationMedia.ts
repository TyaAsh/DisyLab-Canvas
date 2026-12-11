import { recreationFrameTimes, recreationBestFrame, selectRecreationFrames, recreationFrameDifference, type RecreationFrame } from './videoRecreation'
import { recreationOutputTime, recreationStoryboardLayout } from './videoRecreationWhole'
import { recreationAudioEvidence, recreationFrameQuality, type RecreationAudioEvidence, type RecreationComparison } from './videoRecreationEvidence'
import { withProviderDeadline } from './providerTransport'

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
    // Browser-recorded WebM files may omit a duration header; seeking to the end
    // lets the decoder discover it without uploading or remuxing the file.
    if (video.duration === Infinity) {
      await wait('seeked', () => { video.currentTime = 1e10 })
      await wait('seeked', () => { video.currentTime = 0 })
    }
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

/** Local near-duplicate check only; this does not certify semantic edit quality. */
export async function compareRecreationResult(source: Blob, output: Blob, signal: AbortSignal, eventTimes: number[] = []): Promise<RecreationComparison> {
  return withRecreationVideo(source, signal, async (original, seekOriginal) => withRecreationVideo(output, signal, async (result, seekResult) => {
    const sameRatio = Math.abs(original.videoWidth / original.videoHeight - result.videoWidth / result.videoHeight) <= .02
    const report: RecreationComparison = { contentCheck: sameRatio ? 'unchanged' : 'unverified', sourceSeconds: original.duration, outputSeconds: result.duration, warnings: [], frames: [] }
    if (!sameRatio) report.warnings.push('成片画幅与原片不同，请核对是否符合设置。')
    if (Math.abs(original.duration - result.duration) > .15) report.warnings.push('成片与原片时长不同，请核对动作节奏和结尾。')
    const checks: { fraction: number; reason?: 'event-before' | 'event-after' }[] = [.2, .5, .8].map(fraction => ({ fraction }))
    for (const time of [...new Set(eventTimes.filter(time => Number.isFinite(time) && time > .08 && time < original.duration - .08))].sort((a, b) => a - b).slice(0, 2)) {
      checks.push({ fraction: (time - .08) / original.duration, reason: 'event-before' }, { fraction: (time + .08) / original.duration, reason: 'event-after' })
    }
    for (const { fraction, reason } of checks.sort((a, b) => a.fraction - b.fraction)) {
      const resultTime = Math.min(result.duration - .03, result.duration * fraction)
      await seekResult(resultTime)
      const frame = recreationVideoFrame(result, 128), pixels = frame.context.getImageData(0,0,frame.canvas.width,frame.canvas.height).data
      const sourceTime = Math.max(0, Math.min(original.duration - .03, original.duration * fraction))
      await seekOriginal(sourceTime)
      report.frames.push({ sourceTime: Math.round(sourceTime * 1000) / 1000, outputTime: Math.round(resultTime * 1000) / 1000, ...(reason ? { reason } : {}),
        sourceImage: recreationVideoFrame(original, 256).canvas.toDataURL('image/jpeg', .7), outputImage: recreationVideoFrame(result, 256).canvas.toDataURL('image/jpeg', .7) })
      if (!sameRatio) continue
      let distance = Infinity
      for (const time of [...new Set([resultTime, original.duration * fraction, resultTime-.08, resultTime+.08])]) {
        await seekOriginal(Math.max(0, Math.min(original.duration-.03,time)))
        const reference = recreationVideoFrame(original,128)
        distance = Math.min(distance,recreationFrameDifference(pixels,reference.context.getImageData(0,0,reference.canvas.width,reference.canvas.height).data))
        if (distance <= 2.5) break
      }
      if (distance > 2.5) report.contentCheck = 'different'
    }
    return report
  }))
}

export async function inspectRecreationResult(source: Blob, output: Blob, signal: AbortSignal) {
  return (await compareRecreationResult(source, output, signal)).contentCheck
}

/** Decode audio locally. Unsupported containers or missing tracks never block visual analysis. */
export async function measureRecreationAudio(blob: Blob, signal: AbortSignal): Promise<RecreationAudioEvidence> {
  if (typeof AudioContext === 'undefined') return { status: 'unavailable', onsetTimes: [] }
  let context: AudioContext | undefined
  try {
    const decoder = new AudioContext({ sampleRate: 16000 }); context = decoder
    return await withProviderDeadline(async child => {
      const bytes = await blob.arrayBuffer(); child.throwIfAborted()
      const decoded = await decoder.decodeAudioData(bytes); child.throwIfAborted()
      return recreationAudioEvidence(Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i)), decoded.sampleRate)
    }, signal, 8000)
  } catch (error) { signal.throwIfAborted(); return { status: 'unavailable', onsetTimes: [] } }
  finally { void context?.close().catch(() => undefined) }
}

/** Grid copies are analysis inputs only. Saved references remain clean originals. */
export async function recreationAnalysisImages(frames: RecreationFrame[], signal: AbortSignal) {
  const images: string[] = []
  for (const frame of frames) {
    signal.throwIfAborted()
    const bitmap = await createImageBitmap(await (await fetch(frame.image, { signal })).blob())
    try {
      signal.throwIfAborted()
      const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height + 24
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法读取构图测量图。')
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 24)
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1
      ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText(`${frame.time.toFixed(3)}s | 10% grid`, 5, 16)
      for (let n = 1; n < 10; n++) {
        const x = n * bitmap.width / 10, y = 24 + n * bitmap.height / 10
        ctx.beginPath(); ctx.moveTo(x, 24); ctx.lineTo(x, canvas.height); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke()
        ctx.strokeStyle = '#111'; ctx.strokeText(`${n * 10}`, 2, y - 2); ctx.fillText(`${n * 10}`, 2, y - 2); ctx.strokeStyle = 'rgba(255,255,255,.35)'
      }
      images.push(canvas.toDataURL('image/jpeg', .8))
    } finally { bitmap.close() }
  }
  return images
}

export async function sampleRecreationVideo(blob: Blob, signal: AbortSignal, progress: (value: number) => void) {
  const [sampled, audio] = await Promise.all([withRecreationVideo(blob, signal, async (video, seek) => {
    const uniform = recreationFrameTimes(video.duration)
    const base = uniform.length > 112 ? Array.from({ length: 112 }, (_, i) => uniform[Math.round(i * (uniform.length - 1) / 111)]) : uniform
    const candidates = [.08, .16, .3, video.duration / 2 - .08, video.duration / 2, video.duration / 2 + .08]
    const times = [...new Set([...base, ...candidates.filter(time => time >= 0 && time < video.duration), Math.max(0, video.duration - .04)])].sort((a, b) => a - b)
    const frames: RecreationFrame[] = []
    let previous: Uint8ClampedArray | undefined
    for (const [index, time] of times.entries()) {
      signal.throwIfAborted()
      await seek(time)
      const { canvas, context } = recreationVideoFrame(video, 384)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      let change = 0
      if (previous) for (let i = 0; i < pixels.length; i += 16) change += Math.abs(pixels[i] - previous[i]) + Math.abs(pixels[i + 1] - previous[i + 1]) + Math.abs(pixels[i + 2] - previous[i + 2])
      frames.push({ time, image: canvas.toDataURL('image/jpeg', .75), change: change / pixels.length, quality: recreationFrameQuality(pixels, canvas.width, canvas.height) })
      previous = pixels
      progress((index + 1) / times.length * 100)
    }
    const opening = frames.filter(frame => frame.time <= Math.min(1, video.duration / 3))
    const first = recreationBestFrame(opening, 0)!
    let selected = selectRecreationFrames(frames)
    const protectedTimes = new Set([first.time, ...candidates.slice(3)])
    for (const frame of frames.filter(frame => protectedTimes.has(frame.time))) {
      if (selected.some(current => current.time === frame.time)) continue
      const removable = selected.filter(current => !protectedTimes.has(current.time) && current !== selected[0] && current !== selected[selected.length - 1]).sort((a, b) => a.change - b.change)[0]
      if (removable) selected = [...selected.filter(current => current !== removable), frame].sort((a, b) => a.time - b.time)
    }
    const changes = frames.slice(1).map(frame => frame.change).sort((a, b) => a - b), median = changes[Math.floor(changes.length / 2)] || 0
    return { metadata: { seconds: video.duration, width: video.videoWidth, height: video.videoHeight, bytes: blob.size, type: blob.type }, frames: selected,
      evidence: { version: 1 as const, sampledFrames: frames.length, firstFrameTime: first.time, firstFrameUsable: first.quality?.usable ?? false,
        suspectedCuts: frames.filter(frame => frame.change > Math.max(5, median * 3)).map(frame => frame.time).slice(0, 30) } }
  }), measureRecreationAudio(blob, signal)])
  signal.throwIfAborted()
  return { ...sampled, evidence: { ...sampled.evidence, audio } }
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
