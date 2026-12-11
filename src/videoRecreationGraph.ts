import type { CreationRequest } from './creationHistory'
import { recreationKeyframePrompt, recreationReviewPrompt, recreationUsesStoryboard, type RecreationAssetContext, type RecreationDraft, type RecreationRequest } from './videoRecreation'
import { recreationOutputSeconds, recreationOutputTime, recreationWholePrompt } from './videoRecreationWhole'
import { layoutRecreationNodes } from './videoRecreationLayout'

export type RecreationGraphNode = {
  id: string; type?: string; parentId?: string; extent?: unknown; position: { x: number; y: number }; style?: { width?: number | string; height?: number | string }
  data: { kind: string; title: string; body: string; promptText?: string; fileName?: string; imageMediaId?: string; videoMediaId?: string; generationSourceNodeId?: string;
    videoRecreation?: RecreationDraft; videoRecreationAsset?: RecreationAssetContext & { taskNodeId: string; signature: string };
    videoRecreationPrompt?: { taskNodeId: string; assetNodeId: string; signature: string }; creationRequest?: CreationRequest;
    videoRecreationGroup?: { taskNodeId: string; layoutSignature: string }; groupColor?: string; groupIcon?: string; groupCollapsed?: boolean; groupNodeCount?: number; groupExpandedWidth?: number; groupExpandedHeight?: number }
}
type GraphEdge = { id: string; source: string; target: string; type?: string; data?: Record<string, unknown> }
type Session = { id: string; position: { x: number; y: number }; initial: RecreationDraft; origin: { projectId: string; canvasId: string } }
const stamp = (draft: RecreationDraft) => draft.updatedAt || ''
const frameTime = (value: number) => value.toFixed(2).replace(/\.?0+$/, '')

export function recreationPlanBody(draft: RecreationDraft) {
  let seconds: number | undefined
  try { seconds = recreationOutputSeconds(draft) } catch { /* An unfinished draft may not have a target duration yet. */ }
  const count = draft.plan?.shots.length ?? 0, previews = draft.plan?.shots.filter(shot => draft.keyframes[shot.id]?.mediaId).length ?? 0
  return [
    '视频复刻 · 制作方案', draft.source && `参考原片：${draft.source.name}${draft.metadata ? ` · ${frameTime(draft.metadata.seconds)} 秒` : ''}`,
    `成片：${seconds ?? '待设置'} 秒 · ${draft.ratio} · ${draft.resolution.toUpperCase()} · ${draft.audio ? '生成声音' : '无声'}`,
    `方式：${recreationUsesStoryboard(draft) ? `逐镜预览 ${previews}/${count}` : '原视频直接替换 · 全片统一身份'} · ${draft.result?.mediaId ? '完整视频已完成' : draft.wholeVideo?.mediaId ? '返回视频待核对' : draft.wholeVideo?.taskId ? '完整视频任务可取回' : '等待确认 / 制作'}`,
    draft.brief && `替换要求\n${draft.brief}`, draft.plan?.summary, draft.plan && `保留：${draft.plan.preserve}\n替换：${draft.plan.replace}`,
    ...(draft.plan?.subjects?.map(subject => `统一主体：${subject.source} → ${subject.target}\n固定外形：${subject.identity}\n参考图片：${subject.referenceImages.join('、') || '文字设定'}`) ?? []),
    ...(draft.plan?.shots.map((shot, i) => {
      let timing = `${frameTime(shot.start)}–${frameTime(shot.end)} 秒`
      if (seconds && draft.metadata && Math.abs(seconds - draft.metadata.seconds) > .1) timing += ` → 成片 ${frameTime(recreationOutputTime(draft, shot.start))}–${frameTime(recreationOutputTime(draft, shot.end))} 秒`
      return `画面 ${i + 1} · ${timing}\n${shot.camera}\n${shot.prompt}${shot.previewNotes ? `\n画面修改：${shot.previewNotes}` : ''}${shot.caption ? `\n字幕：${shot.caption}` : ''}`
    }) ?? []),
    draft.previewMode === 'board' && `统一分镜预览：${draft.reviewPreview?.mediaId ? '已保存，待确认后生成完整视频' : draft.reviewPreview?.taskId ? '原预览任务可取回' : '等待生成'}${draft.reviewNotes ? `\n最终修改：${draft.reviewNotes}` : ''}`,
    '沿连线查看预览、关键帧与完整视频对应的提示词和模型。',
  ].filter(Boolean).join('\n\n')
}

/** Copy only public request fields; connection credentials can never enter a text node. */
export function recreationRequestSnapshot(request: RecreationRequest): RecreationRequest {
  return { prompt: request.prompt, modelKey: request.modelKey, modelName: request.modelName, ratio: request.ratio, resolution: request.resolution,
    seconds: request.seconds, sourceSeconds: request.sourceSeconds, start: request.start, end: request.end, submittedAt: request.submittedAt, provenance: request.provenance,
    references: request.references?.map(({ kind, name, nodeId, mediaId }) => ({ kind, name, nodeId, mediaId })) }
}

function assetContext(node: RecreationGraphNode, ownerId: string, draft: RecreationDraft): (RecreationAssetContext & { signature: string }) | undefined {
  if (node.data.videoRecreationAsset?.taskNodeId === ownerId) return node.data.videoRecreationAsset
  const mediaId = node.data.imageMediaId || node.data.videoMediaId
  if (node.data.videoRecreationAsset || node.data.generationSourceNodeId && node.data.generationSourceNodeId !== ownerId) return
  if (node.data.generationSourceNodeId !== ownerId && ![...Object.values(draft.keyframes), ...Object.values(draft.previousKeyframes ?? {}).flat(), ...Object.values(draft.clips), draft.reviewPreview, draft.result, draft.wholeVideo].some(asset => asset?.nodeId === node.id)) return
  if (mediaId && draft.reviewPreview?.mediaId === mediaId) return { role: 'review', signature: draft.reviewPreview.signature, request: draft.reviewPreview.request }
  for (const [index, shot] of (draft.plan?.shots ?? []).entries()) {
    const frame = [draft.keyframes[shot.id], ...draft.previousKeyframes?.[shot.id] ?? []].find(asset => asset?.mediaId && asset.mediaId === mediaId)
    if (frame) return { role: 'keyframe', index, shotId: shot.id, signature: frame.signature, request: frame.request }
    const clip = draft.clips[shot.id]
    if (clip?.mediaId && clip.mediaId === mediaId) return { role: 'clip', index, shotId: shot.id, signature: clip.signature, request: clip.request }
  }
  if (mediaId && (draft.result?.mediaId === mediaId || draft.wholeVideo?.mediaId === mediaId)) return { role: 'result', signature: draft.wholeVideo?.signature || draft.result!.signature, request: draft.wholeVideo?.request ?? draft.result?.request }
  if (node.data.generationSourceNodeId !== ownerId) return
  const name = node.data.fileName || node.data.title
  const match = /关键帧\s*(\d+)|镜头\s*(\d+)/.exec(name)
  if (match) { const index = Number(match[1] || match[2]) - 1; return { role: match[1] ? 'keyframe' : 'clip', index, shotId: draft.plan?.shots[index]?.id, signature: `legacy-${node.id}` } }
  if (/复刻成片/.test(name)) return { role: 'result', signature: `legacy-${node.id}` }
}

function savedRequest(node: RecreationGraphNode, context: RecreationAssetContext, draft: RecreationDraft): RecreationRequest {
  const mediaId = node.data.imageMediaId || node.data.videoMediaId
  const archived = context.request || [...Object.values(draft.keyframes), ...Object.values(draft.previousKeyframes ?? {}).flat(), ...Object.values(draft.clips), draft.reviewPreview, draft.wholeVideo, draft.result].find(asset => asset?.mediaId === mediaId)?.request
  if (archived) return recreationRequestSnapshot(archived)
  const receipt = node.data.creationRequest
  if (receipt) return { prompt: receipt.resolvedPrompt || receipt.prompt, modelKey: `${receipt.model.connectionId}::${receipt.model.id}`, modelName: receipt.model.name, ratio: String(receipt.parameters.aspectRatio || draft.ratio), resolution: String(receipt.parameters.resolution || draft.resolution), seconds: Number(receipt.parameters.seconds) || undefined, submittedAt: receipt.createdAt, provenance: 'submitted', references: receipt.references.filter(reference => reference.kind === 'image' || reference.kind === 'video') as RecreationRequest['references'] }
  const shot = draft.plan?.shots.find(item => item.id === context.shotId) || draft.plan?.shots[context.index ?? -1]
  let seconds: number | undefined
  try { seconds = recreationOutputSeconds(draft) } catch { /* Legacy records may be incomplete. */ }
  const prompt = context.role === 'keyframe' && shot ? recreationKeyframePrompt(draft, shot)
    : context.role === 'review' ? recreationReviewPrompt(draft) : context.role === 'result' && draft.wholeVideo && seconds ? recreationWholePrompt(draft, seconds)
      : [shot?.prompt || node.data.body || draft.brief, shot?.camera].filter(Boolean).join('\n')
  const key = context.role === 'keyframe' || context.role === 'review' ? draft.imageModelKey : draft.videoModelKey
  return { prompt, modelKey: key, modelName: key.split('::').at(-1) || '历史模型未记录', ratio: draft.ratio, resolution: draft.resolution, seconds: context.role === 'result' ? seconds : undefined, start: shot?.start, end: shot?.end, submittedAt: stamp(draft), provenance: 'reconstructed' }
}

/** Idempotent graph repair keeps the plan, immutable prompt records and result links together. */
export function reconcileRecreationGraph<N extends RecreationGraphNode, E extends GraphEdge>(graph: { nodes: N[]; edges: E[] }, session: Session, draft: RecreationDraft, added?: N): { nodes: N[]; edges: E[] } {
  let nodes = [...graph.nodes], edges = [...graph.edges]
  let owner = nodes.find(node => node.id === session.id)
  if (!owner) { owner = { id: session.id, type: 'disy', position: session.position, style: { width: 440, height: 360 }, data: { kind: 'text', title: '视频复刻 · 制作方案', body: '', videoRecreation: draft } } as N; nodes.push(owner) }
  nodes = nodes.map(node => node.id === session.id ? { ...node, data: { ...node.data, videoRecreation: draft, body: recreationPlanBody(draft) } } : node)
  if (added && !nodes.some(node => node.id === added.id)) {
    const source = added.data.videoRecreationAsset?.role === 'source'
    const preferred = { x: owner.position.x + (source ? -480 : 1040), y: owner.position.y }
    nodes.push({ ...added, position: preferred })
  }
  const link = (source: string, target: string) => {
    if (source === target || !nodes.some(node => node.id === source) || !nodes.some(node => node.id === target) || edges.some(edge => edge.source === source && edge.target === target)) return
    // New persisted edges use the application's common edge shape; existing subtype fields are preserved above.
    edges.push({ id: `recreation-link-${source}-${target}`, source, target, type: 'luminous', data: { referenceSelected: false } } as unknown as E)
  }
  const sourceNode = nodes.find(node => node.id === draft.source?.nodeId) || nodes.find(node => draft.source?.mediaId && node.data.videoMediaId === draft.source.mediaId)
  const inputIds = new Set([sourceNode?.id, ...draft.brandNodeIds ?? []].filter(Boolean))
  edges = edges.filter(edge => !(edge.target === session.id && edge.id.startsWith('recreation-link-') && !inputIds.has(edge.source)))
  edges = edges.filter(edge => !(edge.source === session.id && edge.id.startsWith('recreation-link-') && [...inputIds].some(id => edge.target === `recreation-prompt-${id}`)))
  if (sourceNode) {
    edges = edges.filter(edge => !(edge.source === session.id && edge.target === sourceNode.id && (edge.id === `${session.id}-${sourceNode.id}` || edge.id.startsWith('recreation-link-'))))
    link(sourceNode.id, session.id)
  }
  for (const nodeId of draft.brandNodeIds ?? []) link(nodeId, session.id)
  for (const asset of [...nodes]) {
    if (!asset.data.imageMediaId && !asset.data.videoMediaId && !('audioMediaId' in asset.data)) continue
    if (inputIds.has(asset.id)) continue
    const context = assetContext(asset, session.id, draft)
    if (!context || context.role === 'source') continue
    const request = recreationRequestSnapshot(savedRequest(asset, context, draft)), promptId = `recreation-prompt-${asset.id}`
    const title = context.role === 'soundtrack' ? '复刻音轨' : context.role === 'review' ? '统一分镜预览' : context.role === 'keyframe' ? `关键帧 ${(context.index ?? 0) + 1}` : context.role === 'clip' ? `旧版片段 ${(context.index ?? 0) + 1}` : '完整视频'
    if (!nodes.some(node => node.id === promptId)) {
      const body = [`${title} · ${request.provenance === 'submitted' ? '实际生成提示词' : '按保存方案整理（原始请求未记录）'}`, `模型：${request.modelName}`, `规格：${request.ratio} · ${request.resolution}${request.seconds ? ` · ${request.seconds} 秒` : ''}`, request.start !== undefined && `原片位置：${frameTime(request.start)}–${frameTime(request.end ?? request.start)} 秒`, request.submittedAt && `记录时间：${request.submittedAt}`, request.prompt].filter(Boolean).join('\n\n')
      const position = { x: asset.position.x - 500, y: asset.position.y }
      nodes.push({ id: promptId, type: 'disy', position, style: { width: 440, height: 280 }, data: { kind: 'text', title: `视频复刻 · ${title}提示词`, body, promptText: request.prompt, generationSourceNodeId: session.id, videoRecreationPrompt: { taskNodeId: session.id, assetNodeId: asset.id, signature: context.signature } } } as N)
    }
    const [connectionId, ...modelId] = request.modelKey.split('::')
    const receipt: CreationRequest | undefined = request.provenance === 'submitted' ? { id: `recreation-request-${asset.id}`, createdAt: request.submittedAt, kind: asset.data.imageMediaId ? 'image' : 'video', prompt: request.prompt, resolvedPrompt: request.prompt,
      model: { connectionId: modelId.length ? connectionId : '', connectionName: request.modelName.split(' · ').slice(1).join(' · '), id: modelId.join('::') || connectionId, name: request.modelName }, origin: { ...session.origin, nodeId: asset.id, sourceNodeId: promptId },
      parameters: { aspectRatio: request.ratio, resolution: request.resolution, seconds: request.seconds, sourceSeconds: request.sourceSeconds }, references: request.references ?? [] } : undefined
    nodes = nodes.map(node => node.id === asset.id ? { ...node, data: { ...node.data, body: node.data.body || request.prompt, videoRecreationAsset: { ...context, taskNodeId: session.id, request }, ...(receipt && !node.data.creationRequest ? { creationRequest: receipt } : {}) } } : node)
    edges = edges.filter(edge => !(edge.source === session.id && edge.target === asset.id && (edge.id === `${session.id}-${asset.id}` || edge.id.startsWith('recreation-link-'))))
    link(session.id, promptId); link(promptId, asset.id)
    for (const reference of request.references ?? []) {
      const input = nodes.find(node => node.id === reference.nodeId) || nodes.find(node => reference.mediaId && (node.data.imageMediaId === reference.mediaId || node.data.videoMediaId === reference.mediaId))
      if (input && input.id !== asset.id) link(input.id, promptId)
    }
  }
  return { nodes: layoutRecreationNodes(nodes, session.id, session.position), edges }
}
