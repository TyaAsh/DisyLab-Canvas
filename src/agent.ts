/*!
 * Copyright (c) 2026 DisyLab. All rights reserved.
 * Proprietary source-available software under LicenseRef-DisyLab-Proprietary.
 * Unauthorized commercial use, redistribution, white-labeling, relicensing,
 * or removal of this copyright notice is prohibited.
 * Repository: https://github.com/TyaAsh/DisyLab-Canvas
 * SPDX-FileCopyrightText: 2026 DisyLab
 * SPDX-License-Identifier: LicenseRef-DisyLab-Proprietary
 */
import type { AgentCanvasEditDraft, AgentCanvasEditProposal } from './agentCanvasEdits'
import type { AgentImageOperationDraft } from './agentImageOperations'
import type { AgentCreativeDirection, AgentWorkflow } from './agentInteraction'

export type AgentMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  references?: AgentImageReference[]
  turnOptions?: AgentTurnOptions
  skillUseId?: string
  questions?: AgentQuestion[]
  directions?: AgentCreativeDirection[]
  mediaBrief?: { requests: string[]; referenceRequests?: string[]; replaces?: string }
  canvasEditDraft?: AgentCanvasEditDraft
  canvasEditTargetQuestion?: boolean
  imageOperation?: AgentImageOperationDraft
  retry?: {
    userMessageId: string
    invocationText: string
    videoGenerationMode?: 'text' | 'image' | 'frames' | 'reference' | 'omni'
    legacyStoryboardPlanId?: string
  }
  filmPlan?: {
    skillSlug: string
    subject: string
    values: Record<string, string | number | boolean>
    references: AgentImageReference[]
    nodeId?: string
    imageModelKey?: string
    videoModelKey?: string
    confirmed?: { summary: string; models: string }
  }
  textNode?: {
    title: string
    content: string
    nodeId?: string
  }
  decision?: AgentDecision
}

export type AgentQuestion = { prompt: string; options: string[]; example?: string }

export const AGENT_REFERENCE_PURPOSES = {
  subject: '主体 / 外观', style: '风格 / 配色', composition: '构图 / 布局', motion: '动作 / 运镜',
} as const

export type AgentReferencePurpose = keyof typeof AGENT_REFERENCE_PURPOSES
export type AgentPace = 'auto' | 'quick' | 'deep'
export type AgentWebReference = { url: string; title: string; summary: string; observations: string[]; limitation: string; readAt: string; pasted?: boolean }
export type AgentModelMention = { key: string; name: string }
export type AgentTurnOptions = {
  workflow?: AgentWorkflow
  directionChoice?: { messageId: string; directionId: string; action: 'generate' | 'refine' }
  pace?: AgentPace
  models?: Partial<Record<'text' | 'image' | 'video', AgentModelMention>>
  styleIds?: string[]
  textNodeIds?: string[]
  webReferences?: AgentWebReference[]
  generation?: AgentGenerationSettings
}

export type AgentGenerationSettings = Pick<AgentMediaSpecs, 'aspectRatio' | 'resolution' | 'detail' | 'duration' | 'count' | 'generationMode'> & { kind: 'image' | 'video'; output?: import('./imageApi').ImageOutput; videoWorkflow?: 'generate' | 'edit' | 'frames'; referenceAudioLinks?: string }

/** Visible composer settings take precedence over model proposals and text defaults. */
export function agentTurnMediaSpecs(requests: readonly string[], kind: 'image' | 'video', settings?: AgentGenerationSettings): AgentMediaSpecs {
  const specs = agentMediaSpecs(requests, kind)
  if (settings?.kind !== kind) return specs
  return {
    ...specs,
    ...Object.fromEntries(Object.entries(settings).filter(([key, value]) => key !== 'kind' && key !== 'videoWorkflow' && value !== undefined)),
  }
}

export function agentPaceGuide(pace: AgentPace | undefined) {
  if (pace === 'quick') return '用户希望简洁回复。目标清楚就按对话方式推进制作，只问会影响交付的问题。'
  if (pace === 'deep') return '用户希望深入推敲。讨论会影响成品的取舍、交付依赖和审核点，按已确认的约束继续。'
  return '按任务复杂度决定回复深度。简单需求按所选对话方式推进。复杂合作只说明当前要决定的创意取舍、推荐方向和下一步，不重复已经确定的信息。'
}

export function agentReferencePurposeGuide(references: ReadonlyArray<Pick<AgentImageReference, 'name' | 'purpose' | 'kind'>>) {
  return references.flatMap((reference, index) => reference.purpose
    ? [`素材${index + 1}（${reference.kind === 'video' ? '视频' : '图片'}，${reference.name}）：${AGENT_REFERENCE_PURPOSES[reference.purpose]}`]
    : []).join('\n')
}

export type AgentImageReference = {
  nodeId: string
  name: string
  url: string
  mediaId?: string
  kind?: 'image' | 'video'
  autoResolved?: boolean
  resolutionReason?: string
  purpose?: AgentReferencePurpose
}

export type AgentContextReference = {
  nodeId: string
  name: string
  kind: 'image' | 'video' | 'text'
  url?: string
  mediaId?: string
  excerpt?: string
  autoResolved?: boolean
  resolutionReason?: string
  purpose?: AgentReferencePurpose
}

export type AgentStyleReference = {
  id: string
  name: string
  url: string
  mediaId?: string
}

export type AgentInvokedStylePreset = {
  id: string
  name: string
  keyword: string
  references: AgentStyleReference[]
}

export type AgentImagePlan = {
  id: string
  status: 'proposed' | 'ready' | 'running' | 'completed' | 'failed' | 'cancelled'
  label?: string
  prompt: string
  referenceNodeIds: string[]
  references?: AgentImageReference[]
  contextReferences?: AgentContextReference[]
  invokedStyleReferences?: AgentStyleReference[]
  styleInvocationWord?: string
  invokedStylePresets?: AgentInvokedStylePreset[]
  aspectRatio: string
  resolution: string
  detail: string
  requestedDetail?: string
  count: number
  /** Separates cards with confirmed draft settings from older composer defaults. */
  hasDraftImageSpecs?: boolean
  deliverableIndex?: number
  imageConnectionId?: string
  imageModelId?: string
  modelLocked?: boolean
  modelMention?: AgentModelMention
  assistantMessageId?: string
  createdAt?: string
  collapsed?: boolean
  nodeId?: string
  results?: Array<{
    id: string
    url: string
    fileName: string
    mediaId?: string
  }>
  error?: string
  execution?: 'automatic' | 'review'
  reviewReason?: string
}

export type AgentInteractionMode = 'answer' | 'clarify' | 'plan' | 'execute' | 'inspect'

export type AgentDecision = {
  mode: AgentInteractionMode
  confidence: number
  needsApproval: boolean
  reason: string
}

export type AgentRun = {
  id: string
  projectId: string
  canvasId: string
  conversationId: string
  canvasRevision: string
  mode: AgentInteractionMode
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  startedAt: string
  updatedAt: string
  title?: string
  stage?: string
}

export type AgentCanvasContextSnapshot = {
  projectId: string
  canvasId: string
  canvasName: string
  revision: string
  selectedNodeIds: string[]
  nodes: Array<{ id: string; kind: string; title: string; status?: string; excerpt?: string }>
  edges: Array<{ source: string; target: string }>
}

export type AgentVideoPlan = {
  referenceAudioLinks?: string
  id: string
  mediaKind: 'video'
  status: 'ready' | 'running' | 'completed' | 'failed' | 'cancelled'
  label?: string
  prompt: string
  referenceFitInstruction?: string
  referenceNodeIds: string[]
  references?: AgentImageReference[]
  contextReferences?: AgentContextReference[]
  invokedStyleReferences?: AgentStyleReference[]
  styleInvocationWord?: string
  invokedStylePresets?: AgentInvokedStylePreset[]
  aspectRatio: string
  resolution: string
  duration: number
  count: number
  generationMode?: 'text' | 'image' | 'frames' | 'reference' | 'omni' | 'edit'
  firstFrameAspect?: number
  videoConnectionId?: string
  videoModelId?: string
  modelLocked?: boolean
  modelMention?: AgentModelMention
  assistantMessageId?: string
  createdAt?: string
  nodeId?: string
  results?: Array<{ id: string; url?: string; mediaId?: string; fileName: string }>
  error?: string
  execution?: 'automatic' | 'review'
  reviewReason?: string
}

export type AgentTextPlan = {
  id: string
  status: 'ready' | 'completed' | 'cancelled'
  title: string
  content: string
  contextReferences?: AgentContextReference[]
  assistantMessageId?: string
  createdAt?: string
  nodeId?: string
}

/** Keep delivered videos in the conversation even after their canvas node is removed. */
export function agentVideoResultEntries(stored: AgentVideoPlan['results'], source?: {
  videoVariants?: Array<{ id: string; mediaId?: string; sourceUrl?: string; fileName: string }>
  videoMediaId?: string; videoUrl?: string; fileName?: string
}) {
  const results = [...(stored ?? [])]
  for (const variant of source?.videoVariants ?? []) {
    if (!results.some(result => result.id === variant.id || result.mediaId && result.mediaId === variant.mediaId)) {
      results.push({ id: variant.id, mediaId: variant.mediaId, url: variant.sourceUrl, fileName: variant.fileName })
    }
  }
  if (!results.length && (source?.videoMediaId || source?.videoUrl)) results.push({ id: source.videoMediaId || source.videoUrl!, mediaId: source.videoMediaId, url: source.videoUrl, fileName: source.fileName || 'disy-video.mp4' })
  return results.length === (stored?.length ?? 0) ? stored : results
}

export type AgentConversation = {
  id: string
  title: string
  messages: AgentMessage[]
  createdAt: string
  updatedAt: string
}

export interface CanvasAgentService {
  sendMessage(conversation: AgentConversation, message: string): Promise<AgentConversation>
}

export type AgentReply = {
  reply: string
  directions?: AgentCreativeDirection[]
  questions?: AgentQuestion[]
  filmDraft?: { subject: string; values: Record<string, unknown> }
  decision?: AgentDecision
  imagePlan?: AgentImagePlanDraft
  imagePlans?: AgentImagePlanDraft[]
  imagePlanIntent?: 'alternatives' | 'deliverables'
  videoPlan?: AgentVideoPlanDraft
  videoPlans?: AgentVideoPlanDraft[]
  textEdits?: AgentCanvasEditProposal[]
  textNode?: {
    title: string
    content: string
  }
}

export type AgentImagePlanDraft = Pick<AgentImagePlan, 'prompt' | 'aspectRatio' | 'resolution' | 'detail' | 'count' | 'label'>

export function resolveAgentImageDraftSettings(
  request: string,
  draft: AgentImagePlanDraft,
  defaults: Pick<AgentImagePlanDraft, 'aspectRatio' | 'resolution' | 'detail' | 'count'>,
) {
  const specs = agentMediaSpecs([request], 'image')
  return {
    aspectRatio: specs.aspectRatio ?? agentMediaSpecs([draft.prompt], 'image').aspectRatio ?? (draft.aspectRatio || defaults.aspectRatio),
    resolution: specs.resolution ?? (draft.resolution || defaults.resolution),
    detail: specs.detail ?? (draft.detail || defaults.detail),
    count: specs.count ?? Math.min(4, Math.max(1, Math.round(draft.count || defaults.count))),
  }
}

export function reconcileAgentImagePlanSpecs(plan: AgentImagePlan): AgentImagePlan {
  if (plan.hasDraftImageSpecs || plan.aspectRatio !== '1:1' || (plan.status !== 'ready' && plan.status !== 'proposed')) return plan
  const specs = resolveAgentImageDraftSettings('', plan, plan)
  return { ...plan, aspectRatio: specs.aspectRatio }
}
export type AgentVideoPlanDraft = Pick<AgentVideoPlan, 'prompt' | 'aspectRatio' | 'resolution' | 'duration' | 'count' | 'label' | 'generationMode'>

export function compactReferenceName(value: string, maxLength = 8) {
  const characters = Array.from(value.trim())
  return characters.length > maxLength ? `${characters.slice(0, maxLength).join('')}...` : value.trim()
}

const CHINESE_DIGITS: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }

function parsePlanCountText(value: string) {
  if (/^\d+$/.test(value)) {
    const count = Number(value)
    return Number.isSafeInteger(count) && count > 0 ? count : null
  }
  if (value === '十') return 10
  const [tensText, onesText] = value.split('十')
  if (onesText !== undefined) {
    const tens = tensText ? CHINESE_DIGITS[tensText] : 1
    const ones = onesText ? CHINESE_DIGITS[onesText] : 0
    return tens !== undefined && ones !== undefined ? tens * 10 + ones : null
  }
  return CHINESE_DIGITS[value] ?? null
}

const agentNumber = String.raw`(\d{1,2}|[一二两三四五六七八九十]{1,3})`
const agentImageCount = new RegExp(String.raw`(?:^|生成|输出|制作|做|出图|出|画|给我|要|一共|总共|共|设计|改成|改为|数量|张数)\s*[:：]?\s*(?:是|要)?\s*${agentNumber}\s*(?:张|幅)`, 'i')
const agentVideoCount = new RegExp(String.raw`(?:^|生成|制作|做|出|输出|给我|要|改成|改为|数量|条数|总共|共)\s*[:：]?\s*${agentNumber}\s*(?:条|段|部|支|个(?![^，。,.\n]{0,8}方案)|份)(?![^，。,.\n]{0,4}(?:方案|方向|创意))`, 'i')
const agentVideoDuration = new RegExp(String.raw`(?:^|[^\d.:−-])${agentNumber}\s*(?:秒钟?|seconds?|s\b)(?!\s*(?:后|处|到|至))`, 'i')

export function requestedAgentImageCount(content: string) {
  const count = agentImageCount.exec(content.normalize('NFKC').trim())?.[1]
  return count ? parsePlanCountText(count) : null
}

export type AgentMediaSpecs = {
  aspectRatio?: string
  resolution?: string
  count?: number
  duration?: number
  detail?: string
  generationMode?: AgentVideoPlan['generationMode']
}

function mediaRequestClauses(value: string) {
  return value.normalize('NFKC').split(/[;。\n]|,\s*(?=(?:再(?:做|生成|制作|出)|然后|接着|另外|最后改|改成|改为|(?:\d+|[一二两三四五六七八九十]+)\s*(?:张|幅|条|段|部|支)[^,;]{0,16}(?:海报|横幅|封面|图片|视频|短片)))/)
    .map((clause) => clause.trim()).filter(Boolean)
}

function clauseMediaKind(clause: string) {
  if (messageExpectsVideoPlans(clause) || /(?:条|段|部|支)(?:.{0,18})(?:视频|短片|广告片)/.test(clause)) return 'video'
  if (messageExpectsImagePlans(clause) || /(?:张|幅)(?:.{0,18})(?:图|海报|横幅|封面)/.test(clause)) return 'image'
}

export function agentVideoDeliverables(requests: readonly string[]) {
  const groups = mediaRequestClauses(requests[0] ?? '').filter((clause) => clauseMediaKind(clause) === 'video')
  if (groups.length < 2) return []
  const requested = groups.map((clause) => agentMediaSpecs([clause], 'video'))
  if (requested.some((group) => !group.count || !group.duration)) return []
  const revisions = agentMediaSpecs(requests.slice(1), 'video')
  return requested.map((group) => ({ ...group, ...revisions, count: group.count }))
}

export function agentVideoFrameRequests(requests: readonly string[], deliverables: number): readonly (readonly string[])[] {
  const groups = mediaRequestClauses(requests[0] ?? '').filter((clause) => clauseMediaKind(clause) === 'video')
  return deliverables > 1 && groups.length === deliverables && groups.some((group) => /首帧|尾帧/.test(group))
    ? groups.map((group) => [group, ...requests.slice(1)])
    : []
}

export function agentRatioSequence(requests: readonly string[]) {
  const numbers = /(?:^|[^\d:])(\d{1,3}(?:\.\d+)?)\s*:\s*(\d{1,3}(?:\.\d+)?)(?![\d.:])/g
  for (const request of [...requests].reverse()) {
    const ratios = [...request.normalize('NFKC').matchAll(numbers)]
      .filter((match) => Number(match[1]) > 0 && Number(match[2]) > 0)
      .map((match) => `${Number(match[1])}:${Number(match[2])}`)
    if (ratios.length) return ratios
  }
  return []
}

export function agentMediaSpecs(requests: readonly string[], kind: 'image' | 'video'): AgentMediaSpecs {
  const specs: AgentMediaSpecs = {}
  const scoped = requests.flatMap((request) => {
    const clauses = mediaRequestClauses(request)
    const kinds = clauses.map(clauseMediaKind)
    if (kinds.includes('image') && kinds.includes('video')) return clauses.filter((_, index) => kinds[index] === kind)
    return clauses.some((clause) => /^(?:最后)?(?:改成|改为)/.test(clause)) ? clauses : [request]
  })
  for (const request of scoped) {
    const text = request.normalize('NFKC').trim().replace(/@\[node:[^\]]+\]/g, '')
    const distinct = new Set(agentRatioSequence([text]))
    if (/画幅跟随首帧|比例跟随首帧/.test(text)) specs.aspectRatio = 'auto'
    else if (distinct.size === 1) specs.aspectRatio = [...distinct][0]
    else if (distinct.size > 1) delete specs.aspectRatio
    else if (/竖屏|竖版|竖幅|\bportrait\b/i.test(text) && !/横屏|横版|横幅|\blandscape\b/i.test(text)) specs.aspectRatio = '9:16'
    else if (/横屏|横版|横幅|\blandscape\b/i.test(text) && !/竖屏|竖版|竖幅|\bportrait\b/i.test(text)) specs.aspectRatio = '16:9'
    else if (/正方形|方形画幅|\bsquare\b/i.test(text)) specs.aspectRatio = '1:1'
    const resolution = (kind === 'video' ? /\b(360p|480p|720p|768p|1080p|2k|4k)\b/i : /\b([124]k)\b/i).exec(text)?.[1]
    if (resolution) specs.resolution = kind === 'video' ? resolution.toLowerCase() : resolution.toUpperCase()
    const countWord = (kind === 'video' ? agentVideoCount : agentImageCount).exec(text)?.[1]
      ?? (kind === 'video' ? /\b(\d{1,2})\s+(?:videos|clips)\b/i : /\b(\d{1,2})\s+(?:images|photos|pictures)\b/i).exec(text)?.[1]
    const count = countWord && parsePlanCountText(countWord)
    if (count) specs.count = count
    if (kind === 'video') {
      const durationWord = agentVideoDuration.exec(text)?.[1]
      const duration = durationWord && parsePlanCountText(durationWord)
      if (duration) specs.duration = duration
      if (/使用现有参考素材|恢复参考素材/.test(text)) delete specs.generationMode
      else if (/视频编辑|(?:编辑|修改)(?:这|这个|这段|原|已有|现有|上传|提供)?(?:段)?视频|(?:修改|替换|移除|删除)[^。；;]{0,24}(?:原视频|视频\s*\d*\s*[里中])|(?:原视频|视频\s*\d*\s*[里中])[^。；;]{0,24}(?:修改|替换|移除|删除|换成)|\bedit (?:(?:this|the|my|original) )?video\b/i.test(text)) specs.generationMode = 'edit'
      else if (/首尾帧|首[、和与]尾帧|首帧[^。；;]{0,60}尾帧|(?:作(?:为)?|当|做)尾帧|first and last frames/i.test(text)) specs.generationMode = 'frames'
      else if (/图生视频|(?:让|把).{0,18}(?:图|画面).{0,10}动起来|作为首帧|首帧图|animate (?:this|the) image/i.test(text)) specs.generationMode = 'image'
      else if (/全能参考|参考视频|视频参考/.test(text)) specs.generationMode = 'omni'
      else if (/图片参考|参考图生视频/.test(text)) specs.generationMode = 'reference'
      else if (/文生视频|只(?:用|按)文字|不(?:用|使用)(?:参考|素材)/.test(text)) specs.generationMode = 'text'
    } else {
      const quality = /(?:画质|品质|质量|精度)\s*(?:为|用|[:：])?\s*(自动|最高|高|中|低)/.exec(text)?.[1]
      const qualities: Record<string, string> = { 自动: 'auto', 最高: 'max', 高: 'high', 中: 'medium', 低: 'low' }
      if (quality) specs.detail = qualities[quality]
    }
  }
  return specs
}

export function resolveAgentMediaContinuation(history: readonly AgentMessage[], request: string, displayRequest = request) {
  const previous = history.at(-1)
  if (previous?.role !== 'assistant' || !previous.mediaBrief) return
  const text = request.trim().replace(/^(?:(?:好的?|可以|麻烦|请|那就|那|我想|能不能|可以帮我|帮我)[，,、\s]*)+/, '')
  if (/^(?:换个话题|另一个任务|新任务|另外(?:帮我|做|生成|设计)|再(?:另外|做|生成|制作|设计)一)/.test(text)) return
  if (!/^(?:改成|改做|做成|转成|用这)/.test(text)) {
    const prior = previous.mediaBrief.requests.join('\n')
    if (messageExpectsVideoPlans(text) && messageExpectsImagePlans(prior) && !messageExpectsVideoPlans(prior)) return
    if (messageExpectsImagePlans(text) && messageExpectsVideoPlans(prior) && !messageExpectsImagePlans(prior)) return
  }
  if (!previous.questions?.length && !previous.directions?.length
    && previous.decision?.mode !== 'clarify'
    && !/(?:其他|其余)不变/.test(text)
    && !/^(?:改成|改为|把.{0,12}(?:改|换)|还是用|其余不变|其他不变|保持其他|按这个|就按|选第|用第|(?:比例|时长|画幅|数量|背景|配色|风格|构图).{0,9}(?:改|调|换|增加|减少|一点))|^(?:比例|画幅|时长|数量|清晰度|画质)\s*[:：]|^\d{1,3}\s*:\s*\d{1,3}\s*[。！!]?$/.test(text)) return
  const questionPrompts = new Set(previous.questions?.map(({ prompt }) => prompt))
  const answersOnly = (value: string) => value.split('\n').filter((line) => !questionPrompts.has(line.trim())).join('\n').trim()
  const answer = answersOnly(text)
  const lastUser = [...history].reverse().find((message) => message.role === 'user')
  return {
    requests: [...previous.mediaBrief.requests, answer].filter(Boolean),
    referenceRequests: [...(previous.mediaBrief.referenceRequests ?? previous.mediaBrief.requests), answersOnly(displayRequest)].filter(Boolean),
    replaces: previous.questions?.length || previous.decision?.mode === 'clarify' ? previous.mediaBrief.replaces : previous.id,
    lastUser,
  }
}

export function continueAgentMediaReferences(prior: readonly AgentImageReference[], added: readonly AgentImageReference[], request: string) {
  if (/只(?:用|按)文字|不(?:用|使用|需要)(?:参考|素材)/.test(request)) return []
  if (/(?:只(?:用|保留)(?:这|新)|(?:移除|不用|去掉|替换)(?:原来|前面|之前|原先|已有|所有|全部)(?:的)?(?:图|视频|参考|素材))/.test(request)) return [...added]
  return [...new Map([...prior, ...added].map((reference) => [reference.nodeId, reference])).values()]
}

export function bindAgentVideoFrames(references: readonly AgentImageReference[], requests: readonly string[], requireExplicitPair = false) {
  const images = references.filter(({ kind }) => kind !== 'video')
  const slots: Array<AgentImageReference | undefined> = [undefined, undefined]
  const issues: Array<string | undefined> = [undefined, undefined]
  for (const request of requests) {
    for (const clause of request.normalize('NFKC').split(/[,;。\n、]/)) {
      const roles = [...clause.matchAll(/(?:首帧|起始帧|尾帧|结束帧)/g)]
      if (!roles.length) continue
      const mentioned = images.filter(({ name }) => name.length > 1 && clause.includes(name)).sort((a, b) => b.name.length - a.name.length)
      const number = /(?:参考图|图片|图)\s*(\d+|[一二两三四五六七八九十]+)(?!\s*[张幅])/.exec(clause)?.[1]
        ?? /第\s*(\d+|[一二两三四五六七八九十]+)\s*(?:张|幅)/.exec(clause)?.[1]
      if (roles.length > 1) {
        if (number || mentioned.length || clause.includes('@')) {
          issues[0] = '请分别说明首帧和尾帧对应的素材。'
          issues[1] = issues[0]
        }
        continue
      }
      const index = /首|起/.test(roles[0][0]) ? 0 : 1
      const ordinal = number ? parsePlanCountText(number) : undefined
      const match = mentioned[0] ?? (ordinal ? images[ordinal - 1] : undefined)
      if (match) {
        slots[index] = match
        issues[index] = undefined
      } else if (number || clause.includes('@')) {
        issues[index] = `找不到作为${index ? '尾帧' : '首帧'}的${number ? `图${number}` : '素材'}，请确认对应素材。`
      }
    }
  }
  const issue = issues.find(Boolean)
  if (issue) return { issue, references: images }
  if (slots[0]?.nodeId && slots[0].nodeId === slots[1]?.nodeId) {
    return { issue: '首帧和尾帧指向同一份素材，请明确两个帧位。', references: images }
  }
  if (requireExplicitPair && images.length > 2) {
    if (!slots[0] || !slots[1]) return { issue: '请说明这条视频对应的首帧和尾帧。', references: images }
    return { references: [slots[0], slots[1]] }
  }
  const remaining = images.filter(({ nodeId }) => !slots.some((reference) => reference?.nodeId === nodeId))
  return { references: [slots[0] ?? remaining.shift(), slots[1] ?? remaining.shift(), ...remaining].filter((reference): reference is AgentImageReference => Boolean(reference)) }
}

export function resolveAgentVideoMode(specs: AgentMediaSpecs, suggested: AgentVideoPlan['generationMode'], imageCount: number, videoCount: number) {
  if (specs.generationMode) return specs.generationMode
  if (videoCount === 1 && suggested === 'edit') return 'edit'
  if (videoCount) return 'omni'
  if (!imageCount) return 'text'
  if (imageCount >= 2 && suggested === 'frames') return 'frames'
  return imageCount === 1 && suggested !== 'reference' ? 'image' : 'reference'
}

export function getRequestedAgentPlanCount(content: string) {
  const match = content.match(/(?:给|要|来|出|提供|做|准备|整理|生成|想要)?\s*(\d+|[一二两三四五六七八九十]+)\s*(?:个|套|份|种|款)?\s*(?:不同的?|备选的?|独立的?)?\s*(?:方案|方向|创意|版本)/i)
  return match ? parsePlanCountText(match[1]) : null
}

export function agentDirectionLimit(content: string) {
  return getRequestedAgentPlanCount(content)
    ?? (/(?:多套|多种|多个|不同|几套|几种|几个|备选|可选).{0,6}(?:方案|方向|创意|版本)|(?:头脑风暴|脑暴|brainstorm)/i.test(content) ? 3 : 1)
}

export function messageRequestsDirectImagePlan(content: string) {
  return /(?:不用|不要|无需)(?:再|先)?(?:选择|提供|给出|查看)?(?:任何|多个|这些|三套)?(?:方案|方向)/i.test(content)
    || /(?:直接|就|照着|按照|按我说的).{0,18}(?:生成|生图|出图|做|制作|设计|修复|修改)/i.test(content)
}

export function requestsAgentImageEdit(content: string) {
  const text = content.replace(/@\[node:[^\]]+\]/g, '')
  return /(?:换背景|替换背景|改背景|去背景|抠图|移除背景|修复原图|调色|去水印|修图|(?:把|将|给).{0,24}(?:背景|颜色|构图).{0,10}(?:改|换)|\b(?:remove|replace|change) (?:the )?background\b)/i.test(text)
}

export function resolveAgentVideoDraftSettings(
  request: string,
  draft: AgentVideoPlanDraft,
  defaults: Pick<AgentVideoPlanDraft, 'aspectRatio' | 'resolution' | 'duration' | 'count'>,
) {
  const specs = agentMediaSpecs([request], 'video')
  return {
    aspectRatio: specs.aspectRatio ?? (draft.aspectRatio || defaults.aspectRatio),
    resolution: specs.resolution ?? (draft.resolution?.toLowerCase() || defaults.resolution),
    duration: specs.duration ?? (draft.duration || defaults.duration),
    count: specs.count ?? Math.min(4, Math.max(1, Math.round(draft.count || defaults.count))),
  }
}

export function messageExpectsImagePlans(content: string) {
  const explicitImageIntent = /(?:生图|出图|绘图|画图|生成图片|生成图像|制作图片|制作海报|设计海报|视觉稿|效果图|封面图|配图)/i.test(content)
    || /(?:生成|制作|设计|创作|画|做|出)(?:.{0,10})(?:图像|图片|海报|视觉画面)/i.test(content)
  return explicitImageIntent
}

export function inferAgentInteractionMode(content: string): AgentDecision {
  const normalized = content.trim()
  const inspect = /(?:检查|分析|审计|评估|看看|为什么|怎么回事|找问题|排查)/i.test(normalized)
  const explicitPlan = /(?:先|只|暂时).{0,8}(?:计划|方案|分析|思路|建议)|(?:不要|先别|暂不).{0,8}(?:执行|生成|修改|动手)|计划模式/i.test(normalized)
  const explicitExecute = /(?:开始|直接|立即|现在|马上|就按|照着|执行|落实|修改好|修复好|生成|制作|创建|删除)/i.test(normalized)
  const ambiguous = normalized.length < 5 || /^(?:这个|那个|它|继续|然后呢|怎么办)[？?。！!]*$/i.test(normalized)
  if (/^(?:(?:请|帮我|先|只|分析一下|看一下)\s*)*(?:检查|分析|审计|评估|看看|为什么|怎么回事|找问题|排查)/.test(normalized)
    && !/(?:然后|并且|之后|接着).{0,14}(?:执行|修改|修复|生成|制作|创建)/.test(normalized)) {
    return { mode: 'inspect', confidence: .93, needsApproval: false, reason: '用户要求先检查或分析现状' }
  }
  if (explicitPlan) return { mode: 'plan', confidence: .96, needsApproval: false, reason: '用户明确要求先规划或暂不执行' }
  if (explicitExecute) return { mode: 'execute', confidence: .88, needsApproval: true, reason: '用户明确要求开始产生变更' }
  if (ambiguous) return { mode: 'clarify', confidence: .72, needsApproval: false, reason: '目标或指代不足以安全执行' }
  if (inspect) return { mode: 'inspect', confidence: .82, needsApproval: false, reason: '用户请求分析现状或定位问题' }
  return { mode: 'answer', confidence: .62, needsApproval: false, reason: '未发现明确执行或规划指令' }
}

export function agentReplyAllowsProposals(local: AgentDecision, reply: Pick<AgentReply, 'decision' | 'questions' | 'directions'>) {
  return local.mode !== 'inspect' && reply.decision?.mode !== 'inspect' && reply.decision?.mode !== 'clarify' && !reply.questions?.length && !reply.directions?.length
}

export function requestsAgentCanvasTextEdits(content: string, hasSelectedText: boolean) {
  if (!/修改|改写|改一下|重写|润色|精简|缩短|改短|更名|重命名|替换|改成|改为|改标题|改正文/.test(content)) return false
  const textField = /文本|文字|文案|标题|正文|脚本/.test(content)
  return (/《[^》]+》|@\[node:/.test(content) && (textField || hasSelectedText || /改写|重写|润色|精简|改短/.test(content)))
    || (textField && /画布|节点|选中|所选/.test(content))
    || (hasSelectedText && /选中|所选|这段|这些|这几段|这个标题|它/.test(content))
}

export function messageExpectsVideoPlans(content: string) {
  if (/(?:生成|制作|设计|出|画|输出).{0,16}(?:张|幅).{0,10}(?:关键帧|视频帧|分镜)/.test(content)) return false
  return /(?:生成|制作|创作|做|出|续写|延展).{0,12}(?:视频|短片|动画|动态画面)/i.test(content)
    || /(?:文生视频|图生视频|视频生成|生成视频|(?:让|把).{0,15}(?:图|画面).{0,8}动起来|\banimate (?:this|the) image\b)/i.test(content)
}

function extractFirstJsonContainer(value: string) {
  const objectStart = value.indexOf('{')
  const arrayStart = value.indexOf('[')
  const start = objectStart < 0 ? arrayStart : arrayStart < 0 ? objectStart : Math.min(objectStart, arrayStart)
  if (start < 0) return null
  const stack: string[] = []
  let quoted = false
  let escaped = false
  for (let index = start; index < value.length; index += 1) {
    const character = value[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quoted = false
      continue
    }
    if (character === '"') quoted = true
    else if (character === '{') stack.push('}')
    else if (character === '[') stack.push(']')
    else if (character === '}' || character === ']') {
      if (stack.at(-1) !== character) return null
      stack.pop()
      if (!stack.length) return value.slice(start, index + 1)
    }
  }
  return null
}

function normalizeAgentReplyRecord(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    const records = value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
    const protocolRecords = records.filter((record) => ['reply', 'decision', 'imagePlan', 'imagePlans', 'videoPlan', 'videoPlans', 'textNode', 'textEdits', 'filmDraft', 'directions', 'questions'].some((field) => field in record))
    return protocolRecords.length ? Object.assign({}, ...protocolRecords) : null
  }
  return value && typeof value === 'object' ? value as Record<string, unknown> : null
}

function parseAgentReplyRecord(value: string) {
  const attempts = [value, extractFirstJsonContainer(value)].filter((item, index, items): item is string => Boolean(item) && items.indexOf(item) === index)
  for (const attempt of attempts) {
    try {
      let parsed: unknown = JSON.parse(attempt)
      if (typeof parsed === 'string') parsed = JSON.parse(parsed)
      const record = normalizeAgentReplyRecord(parsed)
      if (record) return record
    } catch {
      // Try the next cleaned JSON candidate.
    }
  }
  return null
}

function extractMalformedReply(value: string) {
  const match = value.match(/["']?reply["']?\s*:\s*["']((?:\\.|[^"'\\])*)["']/s)
  if (!match) return ''
  try {
    return (JSON.parse(`"${match[1]}"`) as string).trim()
  } catch {
    return match[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim()
  }
}

function looksLikeAgentProtocolPayload(value: string) {
  const cleaned = value.trim()
  const hasProtocolField = /(?:["']|\\["'])?(?:reply|decision|imagePlans?|videoPlans?|textNode|textEdits|filmDraft|directions|questions)(?:["']|\\["'])?\s*:/i.test(cleaned)
  if (!hasProtocolField) return false
  return /^```(?:json|js)?/i.test(cleaned)
    || /^[\[{"']/.test(cleaned)
    || /\{[\s\S]*(?:reply|imagePlans?|videoPlans?|textNode|textEdits|filmDraft|directions|questions)\s*:/i.test(cleaned)
    || /^(?:reply|imagePlans?|videoPlans?|textNode|textEdits|filmDraft|directions|questions)\s*:/i.test(cleaned)
    || /(?:^|\n)\s*(?:reply|imagePlans?|videoPlans?|textNode|textEdits|filmDraft|directions|questions)\s*:/i.test(cleaned)
}

export function normalizeAgentMessageContent(content: string) {
  return looksLikeAgentProtocolPayload(content) ? parseAgentReply(content).reply : content
}

export function buildAgentConversationContext(messages: AgentMessage[], recentCount = 12) {
  const recent = messages.slice(-recentCount)
  const older = messages.slice(0, -recentCount)
  const summary = older.slice(-24).map((message) => {
    const content = normalizeAgentMessageContent(message.content).replace(/\s+/g, ' ').trim()
    return `${message.role === 'user' ? '用户' : 'Disy'}：${content.slice(0, 180)}`
  }).join('\n')
  const transcript = recent.map((message, index) => {
    const content = message.role === 'assistant' ? [normalizeAgentMessageContent(message.content), message.directions?.map((direction, index) =>
      `创意方向${index + 1}「${direction.title}」：${direction.description}\n要求：${direction.brief.slice(0, 700)}`).join('\n')].filter(Boolean).join('\n') : message.content
    const bounded = index === recent.length - 1 || content.length <= 1600 ? content : `${content.slice(0, 1100)}\n[中段略]\n${content.slice(-480)}`
    return `${message.role === 'user' ? '用户' : 'Disy'}：${bounded}`
  }).join('\n')
  return summary ? `较早对话摘要（按原顺序压缩）：\n${summary}\n\n最近对话：\n${transcript}` : transcript
}

export function parseAgentReply(raw: string): AgentReply {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    const value = parseAgentReplyRecord(cleaned)
    if (!value) throw new Error('Invalid Agent response payload')
    const reply = typeof value.reply === 'string' ? value.reply.trim() : ''
    const directions: AgentCreativeDirection[] = []
    if (Array.isArray(value.directions)) {
      for (const item of value.directions) {
        if (!item || typeof item !== 'object' || (item.kind !== 'image' && item.kind !== 'video')) continue
        const title = typeof item.title === 'string' ? item.title.trim().slice(0, 50) : ''
        const description = typeof item.description === 'string' ? item.description.trim().slice(0, 360) : ''
        const brief = typeof item.brief === 'string' ? item.brief.trim().slice(0, 6000) : ''
        if (!title || !description || !brief || directions.some(direction => direction.title === title)) continue
        directions.push({ id: `direction-${directions.length + 1}`, title, description, brief, kind: item.kind,
          recommended: item.recommended === true && !directions.some(direction => direction.recommended) })
        if (directions.length === 3) break
      }
    }
    const questions: AgentQuestion[] = []
    if (Array.isArray(value.questions)) {
      for (const item of value.questions.slice(0, 4)) {
        if (typeof item?.prompt !== 'string') continue
        const prompt = item.prompt.trim().slice(0, 180)
        if (!prompt || questions.some((question) => question.prompt === prompt)) continue
        const options = Array.isArray(item.options)
          ? [...new Set<string>(item.options.filter((option: unknown) => typeof option === 'string').map((option: string) => option.trim().slice(0, 120)).filter(Boolean))].slice(0, 5)
          : []
        questions.push({ prompt, options, example: typeof item.example === 'string' ? item.example.trim().slice(0, 160) : undefined })
      }
    }
    const draft = value.filmDraft && typeof value.filmDraft === 'object' ? value.filmDraft as Record<string, unknown> : null
    const filmDraft = typeof draft?.subject === 'string' && draft.subject.trim()
      && draft.values && typeof draft.values === 'object' && !Array.isArray(draft.values)
      ? { subject: draft.subject.trim().slice(0, 8000), values: draft.values as Record<string, unknown> }
      : undefined
    const decisionValue = value.decision && typeof value.decision === 'object' && !Array.isArray(value.decision)
      ? value.decision as Record<string, unknown>
      : null
    const decisionModes: AgentInteractionMode[] = ['answer', 'clarify', 'plan', 'execute', 'inspect']
    const decisionMode = decisionModes.find((mode) => mode === decisionValue?.mode)
    const decision = decisionMode ? {
      mode: decisionMode,
      confidence: Math.min(1, Math.max(0, Number(decisionValue?.confidence) || 0)),
      needsApproval: Boolean(decisionValue?.needsApproval),
      reason: typeof decisionValue?.reason === 'string' ? decisionValue.reason.trim() : '',
    } satisfies AgentDecision : undefined
    const candidates = Array.isArray(value.imagePlans)
      ? value.imagePlans.filter((candidate): candidate is Record<string, unknown> => Boolean(candidate) && typeof candidate === 'object')
      : value.imagePlan && typeof value.imagePlan === 'object'
        ? [value.imagePlan as Record<string, unknown>]
        : []
    const imagePlans = candidates
      .map((candidate, index): AgentImagePlanDraft | null => {
        const prompt = typeof candidate.prompt === 'string' ? candidate.prompt.trim() : ''
        if (!prompt) return null
        return {
          label: typeof candidate.label === 'string' && candidate.label.trim() ? candidate.label.trim() : `方案${index + 1}`,
          prompt,
          aspectRatio: typeof candidate.aspectRatio === 'string' ? candidate.aspectRatio : '',
          resolution: typeof candidate.resolution === 'string' ? candidate.resolution : '',
          detail: typeof candidate.detail === 'string' ? candidate.detail : '',
          count: Math.min(4, Math.max(1, Number(candidate.count) || 1)),
        }
      })
      .filter((candidate): candidate is AgentImagePlanDraft => Boolean(candidate))
    const videoCandidates = Array.isArray(value.videoPlans)
      ? value.videoPlans.filter((candidate): candidate is Record<string, unknown> => Boolean(candidate) && typeof candidate === 'object')
      : value.videoPlan && typeof value.videoPlan === 'object'
        ? [value.videoPlan as Record<string, unknown>]
        : []
    const videoPlans = videoCandidates
      .map((candidate, index): AgentVideoPlanDraft | null => {
        const prompt = typeof candidate.prompt === 'string' ? candidate.prompt.trim() : ''
        if (!prompt) return null
        return {
          label: typeof candidate.label === 'string' && candidate.label.trim() ? candidate.label.trim() : `视频方案${index + 1}`,
          prompt,
          aspectRatio: typeof candidate.aspectRatio === 'string' ? candidate.aspectRatio : '',
          resolution: typeof candidate.resolution === 'string' ? candidate.resolution : '',
          duration: Number.isFinite(Number(candidate.duration)) ? Math.min(30, Math.max(0, Number(candidate.duration))) : 0,
          generationMode: (['text', 'image', 'frames', 'reference', 'omni', 'edit'] as const).find((mode) => mode === candidate.generationMode),
          count: Math.min(4, Math.max(1, Number(candidate.count) || 1)),
        }
      })
      .filter((candidate): candidate is AgentVideoPlanDraft => Boolean(candidate))
    const rawTextNode = value.textNode && typeof value.textNode === 'object'
      ? value.textNode as Record<string, unknown>
      : null
    const textNodeContent = typeof rawTextNode?.content === 'string' ? rawTextNode.content.trim() : ''
    const textNode = textNodeContent
      ? {
          title: typeof rawTextNode?.title === 'string' && rawTextNode.title.trim() ? rawTextNode.title.trim() : 'Agent 文本',
          content: textNodeContent,
        }
      : undefined
    const textEdits = Array.isArray(value.textEdits) ? value.textEdits.slice(0, 8).flatMap((item): AgentCanvasEditProposal[] => {
      if (!item || typeof item !== 'object' || typeof item.nodeId !== 'string' || (!Object.hasOwn(item, 'title') && !Object.hasOwn(item, 'body'))) return []
      return [{ nodeId: item.nodeId, title: typeof item.title === 'string' ? item.title : undefined, body: typeof item.body === 'string' ? item.body : undefined }]
    }) : []
    return {
      reply: reply
        || (directions.length ? '我整理了几个不同的创意方向，可以直接选一个开始，也可以继续细化。' : '')
        || (questions.length ? '先确认几个细节，我们就能继续。' : '')
        || (imagePlans.length ? `我已整理好${imagePlans.length > 1 ? `${imagePlans.length}份` : '一份'}图像方案，请选择并确认后生成。` : '')
        || (videoPlans.length ? `我已整理好${videoPlans.length > 1 ? `${videoPlans.length}份` : '一份'}视频方案，请确认后生成。` : '')
        || (filmDraft ? '成片方案整理好了，可以先看一眼再开始制作。' : '')
        || (textEdits.length ? '修改建议已整理好，确认后才会更新画布。' : '')
        || (textNode ? '最终文本已整理好，确认后可加入画布。' : '这次回复格式异常，请重新发送一次。'),
      decision,
      directions: directions.length ? directions : undefined,
      questions: questions.length ? questions : undefined,
      filmDraft,
      imagePlanIntent: value.imagePlanIntent === 'deliverables' || value.imagePlanIntent === 'alternatives' ? value.imagePlanIntent : undefined,
      imagePlan: imagePlans[0],
      imagePlans: imagePlans.length ? imagePlans : undefined,
      videoPlan: videoPlans[0],
      videoPlans: videoPlans.length ? videoPlans : undefined,
      textNode,
      textEdits: textEdits.length ? textEdits : undefined,
    }
  } catch {
    const recoveredReply = extractMalformedReply(cleaned)
    const looksLikeProtocolPayload = looksLikeAgentProtocolPayload(cleaned)
    return { reply: recoveredReply || (looksLikeProtocolPayload ? '这次回复格式异常，请重新发送一次。' : cleaned) }
  }
}

export const canvasAgentAvailability = 'available' as const
