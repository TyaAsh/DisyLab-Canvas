import { recreationKeyframeSignature, type RecreationAssetContext, type RecreationDraft } from './videoRecreation'

export type RecreationMediaCandidate = RecreationAssetContext & { mediaId: string; nodeId: string; signature?: string }
type RecoveryNode = { id: string; data: { kind: string; title?: string; fileName?: string; generationSourceNodeId?: string; imageMediaId?: string; videoMediaId?: string; videoRecreationAsset?: RecreationAssetContext & { taskNodeId: string; signature: string } } }
export function recreationMediaCandidates(nodes: RecoveryNode[], ownerId: string): RecreationMediaCandidate[] {
  return nodes.flatMap<RecreationMediaCandidate>(node => {
    const data = node.data, meta = data.videoRecreationAsset
    if (data.generationSourceNodeId !== ownerId && meta?.taskNodeId !== ownerId) return []
    const mediaId = data.kind === 'image' ? data.imageMediaId : data.videoMediaId
    if (!mediaId) return []
    if (meta?.taskNodeId === ownerId) return [{ ...meta, mediaId, nodeId: node.id }]
    const label = (data.fileName || data.title || '').replace(/\.(?:png|jpe?g|webp|mp4|webm)$/i, '')
    const frame = /(?:^|·\s*)关键帧\s*(\d+)$/.exec(label)
    const clip = /(?:^|·\s*)镜头\s*(\d+)$/.exec(label)
    if (data.kind === 'image' && frame) return [{ role: 'keyframe' as const, index: Number(frame[1]) - 1, mediaId, nodeId: node.id }]
    if (data.kind === 'video' && clip) return [{ role: 'clip' as const, index: Number(clip[1]) - 1, mediaId, nodeId: node.id }]
    return []
  })
}

/** Repair the gap between saved canvas artifacts and an interrupted checkpoint without generating anything. */
export async function recoverRecreationMedia(draft: RecreationDraft, candidates: RecreationMediaCandidate[], exists: (mediaId: string) => Promise<boolean>, imageBaseUrl?: string) {
  if (!draft.plan) return draft
  const repaired = { ...draft, keyframes: { ...draft.keyframes }, clips: { ...draft.clips } }
  let changed = false
  for (const [index, shot] of draft.plan.shots.entries()) {
    const saved = draft.keyframes[shot.id]
    if (saved?.mediaId && await exists(saved.mediaId)) continue
    const expected = imageBaseUrl ? await recreationKeyframeSignature(draft, shot, imageBaseUrl) : saved?.signature
    const matching = candidates.filter(candidate => candidate.role === 'keyframe' && (candidate.shotId ? candidate.shotId === shot.id : candidate.index === index))
    for (const candidate of [...matching].reverse()) {
      if (candidate.signature && expected && candidate.signature !== expected) continue
      if (!candidate.signature && (shot.previewRevision || shot.previewNotes)) continue
      if (saved?.signature && expected && saved.signature !== expected && !candidate.signature) continue
      if (!await exists(candidate.mediaId)) continue
      const signature = candidate.signature || expected
      if (!signature) continue
      repaired.keyframes[shot.id] = { mediaId: candidate.mediaId, nodeId: candidate.nodeId, signature, recoveredFromCanvas: true, request: candidate.request ?? saved?.request }
      changed = true; break
    }
  }
  for (const [index, shot] of draft.plan.shots.entries()) {
    const saved = draft.clips[shot.id]
    if (!saved?.signature || saved.mediaId && await exists(saved.mediaId)) continue
    const matching = candidates.filter(candidate => candidate.role === 'clip' && (candidate.shotId ? candidate.shotId === shot.id : candidate.index === index) && candidate.signature === saved.signature)
    for (const candidate of [...matching].reverse()) if (await exists(candidate.mediaId)) {
      repaired.clips[shot.id] = { mediaId: candidate.mediaId, nodeId: candidate.nodeId, signature: saved.signature, taskId: saved.taskId, recoveredFromCanvas: true, request: candidate.request ?? saved.request }
      changed = true; break
    }
  }
  const whole = draft.wholeVideo
  const preview = draft.reviewPreview
  if (preview && (!preview.mediaId || !await exists(preview.mediaId))) {
    for (const candidate of [...candidates].reverse()) if (candidate.role === 'review' && candidate.signature === preview.signature && await exists(candidate.mediaId)) {
      repaired.reviewPreview = { ...preview, mediaId: candidate.mediaId, nodeId: candidate.nodeId, recoveredFromCanvas: true, request: candidate.request ?? preview.request }
      changed = true; break
    }
  }
  if (whole && (!whole.mediaId || !await exists(whole.mediaId))) {
    for (const candidate of [...candidates].reverse()) if (candidate.role === 'result' && candidate.signature === whole.signature && await exists(candidate.mediaId)) {
      repaired.wholeVideo = { ...whole, mediaId: candidate.mediaId, nodeId: candidate.nodeId, recoveredFromCanvas: true, request: candidate.request ?? whole.request }
      changed = true; break
    }
  }
  return changed ? repaired : draft
}
