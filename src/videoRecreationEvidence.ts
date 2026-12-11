export type RecreationFrameQuality = { brightness: number; contrast: number; sharpness: number; usable: boolean }
export type RecreationAudioEvidence = { status: 'measured' | 'silent' | 'unavailable'; onsetTimes: number[]; bpm?: number }
export type RecreationEvidence = { version: 1; sampledFrames: number; firstFrameTime: number; firstFrameUsable: boolean; suspectedCuts: number[]; audio: RecreationAudioEvidence }
export type RecreationMotion = { camera?: string; subject?: string; anchors?: string[]; bounds?: { x: number; y: number; width: number; height: number }; events?: { time: number; action: string; referenceImages?: number[] }[] }
export type RecreationRisk = { kind: 'dialogue' | 'reflection' | 'hand-contact' | 'crowd' | 'overlay' | 'long-continuity'; detail: string }
export type RecreationComparison = { contentCheck: 'unchanged' | 'different' | 'unverified'; sourceSeconds: number; outputSeconds: number; warnings: string[]; frames: { sourceTime: number; outputTime: number; sourceImage: string; outputImage: string; reason?: 'event-before' | 'event-after' }[] }

/** Local image statistics are quality hints, never face/eye detection. */
export function recreationFrameQuality(pixels: Uint8ClampedArray, width: number, height: number): RecreationFrameQuality {
  if (width < 2 || height < 2 || pixels.length !== width * height * 4) return { brightness: 0, contrast: 0, sharpness: 0, usable: false }
  const gray = new Float32Array(width * height)
  let sum = 0, squares = 0, edges = 0, count = 0
  for (let i = 0; i < gray.length; i++) { const p = i * 4, value = .2126 * pixels[p] + .7152 * pixels[p + 1] + .0722 * pixels[p + 2]; gray[i] = value; sum += value; squares += value * value }
  const brightness = sum / gray.length, contrast = Math.sqrt(Math.max(0, squares / gray.length - brightness ** 2))
  for (let y = 1; y < height; y++) for (let x = 1; x < width; x++) { const i = y * width + x; edges += Math.abs(gray[i] - gray[i - 1]) + Math.abs(gray[i] - gray[i - width]); count += 2 }
  const sharpness = edges / Math.max(1, count)
  return { brightness: Math.round(brightness * 10) / 10, contrast: Math.round(contrast * 10) / 10, sharpness: Math.round(sharpness * 100) / 100, usable: brightness > 7 && brightness < 249 && contrast > 2 && sharpness > .15 }
}

/** RMS transients describe audio energy, not lyrics, speech or certified beats. */
export function recreationAudioEvidence(channels: Float32Array[], sampleRate: number): RecreationAudioEvidence {
  if (!channels.length || !Number.isFinite(sampleRate) || sampleRate < 1000 || !channels[0].length) return { status: 'unavailable', onsetTimes: [] }
  const size = Math.max(1, Math.round(sampleRate * .02)), energies: number[] = []
  for (let start = 0; start < channels[0].length; start += size) {
    let energy = 0, count = 0
    for (const channel of channels) for (let i = start; i < Math.min(start + size, channel.length); i++) { energy += channel[i] ** 2; count++ }
    energies.push(Math.sqrt(energy / Math.max(1, count)))
  }
  const peak = Math.max(...energies)
  if (peak < .0005) return { status: 'silent', onsetTimes: [] }
  const onsets: number[] = []
  for (let i = 1; i < energies.length - 1; i++) {
    const before = energies.slice(Math.max(0, i - 8), i), baseline = before.reduce((a, b) => a + b, 0) / before.length
    const time = i * size / sampleRate
    if (energies[i] > Math.max(.004, peak * .12, baseline * 1.7) && energies[i] > energies[i - 1] * 1.3 && energies[i] >= energies[i + 1] && (!onsets.length || time - onsets[onsets.length - 1] >= .2)) onsets.push(Math.round(time * 1000) / 1000)
  }
  const intervals = onsets.slice(1).map((time, i) => time - onsets[i]), sorted = [...intervals].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)]
  const regular = intervals.length >= 4 && median >= .25 && median <= 1.5 && intervals.every(interval => Math.abs(interval - median) <= median * .12)
  return { status: 'measured', onsetTimes: onsets.slice(0, 240), ...(regular ? { bpm: Math.round(60 / median) } : {}) }
}

/** Optional model observations are bounded and kept separate from replacement identities. */
export function parseRecreationMotion(value: unknown, start: number, end: number, imageCount = 0): RecreationMotion | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>, text = (input: unknown, limit = 500) => typeof input === 'string' ? input.trim().slice(0, limit) : undefined
  const bounds = raw.bounds as Record<string, unknown> | undefined
  const validBounds = bounds && ['x', 'y', 'width', 'height'].every(key => typeof bounds[key] === 'number' && Number.isFinite(bounds[key]) && (bounds[key] as number) >= 0 && (bounds[key] as number) <= 100)
    && Number(bounds.width) > 0 && Number(bounds.height) > 0 && Number(bounds.x) + Number(bounds.width) <= 100 && Number(bounds.y) + Number(bounds.height) <= 100
  return { camera: text(raw.camera), subject: text(raw.subject),
    ...(validBounds ? { bounds: { x: Number(bounds.x), y: Number(bounds.y), width: Number(bounds.width), height: Number(bounds.height) } } : {}),
    anchors: Array.isArray(raw.anchors) ? raw.anchors.map(v => text(v, 200)).filter((v): v is string => Boolean(v)).slice(0, 4) : [],
    events: Array.isArray(raw.events) ? raw.events.filter((event): event is { time: number; action: string; referenceImages?: unknown[] } => Boolean(event) && typeof event === 'object' && typeof event.time === 'number' && Number.isFinite(event.time) && event.time >= start && event.time <= end && Boolean(text(event.action))).slice(0, 8).map(event => ({ time: event.time, action: text(event.action)!, ...(Array.isArray(event.referenceImages) ? { referenceImages: [...new Set(event.referenceImages.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= imageCount))] } : {}) })).sort((a, b) => a.time - b.time) : [] }
}

export function parseRecreationRisks(value: unknown): RecreationRisk[] {
  const kinds = ['dialogue', 'reflection', 'hand-contact', 'crowd', 'overlay', 'long-continuity']
  return Array.isArray(value) ? value.filter(risk => risk && kinds.includes(risk.kind) && typeof risk.detail === 'string' && risk.detail.trim()).slice(0, 6).map(risk => ({ kind: risk.kind, detail: risk.detail.trim().slice(0, 400) })) : []
}
