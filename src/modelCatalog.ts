import type { ModelCapability } from './store'

export type ModelMetadata = {
  description?: string
  sourceUrl?: string
  fetchedAt?: string
  price?: { amount: number; currency: 'CNY'; unit: 'second' | 'request' }
  limits?: { images?: number; videos?: number; audios?: number; prompt?: number; maxImageBytes?: number; maxAssets?: number; durations?: number[]; ratios?: string[]; resolutions?: string[] }
}
export type CatalogModel = { id: string; name: string; capability: ModelCapability; metadata?: ModelMetadata }

/** Persist only display metadata, never arbitrary upstream payloads or credentials. */
export function readModelMetadata(value: unknown): ModelMetadata | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as ModelMetadata
  const result: ModelMetadata = {}
  if (typeof row.description === 'string' && row.description.trim()) result.description = row.description.trim().slice(0, 2000)
  if (typeof row.sourceUrl === 'string' && /^https:\/\/(?:www\.|apigo\.)?hfsyapi\.cn\//.test(row.sourceUrl)) result.sourceUrl = row.sourceUrl
  if (typeof row.fetchedAt === 'string' && Number.isFinite(Date.parse(row.fetchedAt))) result.fetchedAt = row.fetchedAt
  if (row.price && typeof row.price.amount === 'number' && Number.isFinite(row.price.amount) && row.price.amount >= 0 && row.price.currency === 'CNY' && ['second','request'].includes(row.price.unit)) result.price = { amount:row.price.amount, currency:'CNY', unit:row.price.unit }
  if (row.limits && typeof row.limits === 'object') {
    const limits: NonNullable<ModelMetadata['limits']> = {}
    for (const key of ['images','videos','audios','prompt','maxImageBytes','maxAssets'] as const) if (typeof row.limits[key] === 'number' && Number.isFinite(row.limits[key]) && row.limits[key]! >= 0) limits[key] = row.limits[key]
    for (const key of ['ratios','resolutions'] as const) if (Array.isArray(row.limits[key])) limits[key] = row.limits[key].filter((v): v is string => typeof v === 'string').slice(0, 40)
    if (Array.isArray(row.limits.durations)) limits.durations = row.limits.durations.filter(v => typeof v === 'number' && Number.isFinite(v) && v > 0).slice(0, 120)
    result.limits = limits
  }
  return Object.keys(result).length ? result : undefined
}

/** Defaults affect selection only; fetching the catalogue always retains other models. */
export function defaultMediaModelEnabled(model: { id: string; capability: ModelCapability }) {
  const id = model.id.trim().toLowerCase().replace(/[ _]+/g, '-')
  if (model.capability === 'image') return /^(?:gpt-image-2|gpt-image-2\.6(?:-(?:flare|sunburst))?)$/.test(id)
    || /^(?:nano-banana|seedream)(?:-|$)/.test(id)
  if (model.capability === 'video') return id !== 'sd-2.5-1080-final' && (/^(?:sd-|happywan-|wan(?:[-.\d]|$))/.test(id) || id === 'video-upscale')
  if (model.capability === 'audio') return id === 'seed-audio-1.5'
  return false
}

/** Retired models stay excluded even when an upstream catalog still lists them. */
export function isRemovedModel(model: { id: string; name?: string }) {
  return /muse/i.test(`${model.id} ${model.name ?? ''}`)
}

export function isRemovedProvider(connection: { baseUrl: string }) {
  try { return /(?:^|\.)(?:meta|muse)\.ai$/i.test(new URL(connection.baseUrl.trim()).hostname) } catch { return false }
}

export function inferModelCapability(modelId: string): ModelCapability {
  if (/audio|suno|tts|voice|speech|music/i.test(modelId)) return 'audio'
  // Image markers must run before generic gpt/gemini chat families.
  if (/image|seedream|imagen|flux|banana|dall-e|gpt-image/i.test(modelId)) return 'image'
  if (/video|seedance|sora|veo|gemini-omni|apimart-zoe|kling|runway|hailuo|minimax-h3|happyhorse|wan(?:2\.\d)?|(?:^|[-_.])sd-2(?:[.\d-]|$)|(?:^|[-_.])(?:t2v|i2v|r2v)(?:[-_.]|$)/i.test(modelId)) return 'video'
  // Providers often omit modality metadata for chat models; classify known LLM families as text.
  if (/(?:^|[-_.\/])(?:gpt|o[1-9]|claude|gemini|deepseek|qwen|glm|moonshot|kimi|mistral|llama|grok|command-r)(?:[-_.\/]|$)/i.test(modelId)
    || /chat|instruct|completion|^(?:doubao-seed-|minimax-m)/i.test(modelId)) return 'text'
  return 'unknown'
}

function readModelAvailability(item: Record<string, unknown>) {
  if (item.available === false || item.enabled === false || item.is_available === false || item.isAvailable === false) return false
  if (item.disabled === true || item.deprecated === true || item.retired === true) return false
  const status = JSON.stringify([item.status, item.state, item.availability]).toLowerCase()
  return !/not[_ -]?support|unsupported|disable|disabled|closed|offline|unavailable|deprecated|retired|inactive|not[_ -]?found|不存在|不支持|已下线|关闭|不可用|停用|废弃/.test(status)
}

function readDeclaredCapability(item: Record<string, unknown>, modelId: string): ModelCapability {
  const declared = [item.capability, item.type, item.task, item.mode, item.modalities]
    .flatMap((value) => Array.isArray(value) ? value : [value])
    .filter((value): value is string => typeof value === 'string').join(' ').toLowerCase()
  if (/image|vision-generation|text-to-image/.test(declared)) return 'image'
  if (/video|text-to-video|image-to-video/.test(declared)) return 'video'
  if (/audio|speech|music|text-to-speech|tts/.test(declared)) return 'audio'
  if (inferModelCapability(modelId) === 'video') return 'video'
  if (/text|chat|completion|language/.test(declared)) return 'text'
  return inferModelCapability(modelId)
}

export function parseRemoteModelCatalog(payload: unknown): CatalogModel[] {
  const findRows = (value: unknown, depth = 0): unknown[] => {
    if (Array.isArray(value)) return value
    if (!value || typeof value !== 'object' || depth > 4) return []
    const record = value as Record<string, unknown>
    for (const key of ['data', 'models', 'items', 'result', 'list', 'model_list', 'modelList']) {
      const rows = findRows(record[key], depth + 1)
      if (rows.length) return rows
    }
    return []
  }
  const rows = findRows(payload)
  const models = rows.map((model) => {
    if (typeof model === 'string') return { id: model.trim(), name: model.trim(), capability: inferModelCapability(model) }
    if (!model || typeof model !== 'object') return { id: '', name: '', capability: 'unknown' as const }
    const item = model as Record<string, unknown>
    const id = String(item.id ?? item.model ?? item.model_id ?? item.model_name ?? item.slug ?? item.key ?? '').trim()
    const name = String(item.name ?? item.display_name ?? item.displayName ?? item.title ?? id).trim()
    const metadata = readModelMetadata({ description:item.description })
    return readModelAvailability(item) ? { id, name, capability: readDeclaredCapability(item, id), ...(metadata ? { metadata } : {}) } : { id: '', name: '', capability: 'unknown' as const }
  }).filter((model) => model.id && !isRemovedModel(model))
  return Array.from(new Map(models.map((model) => [model.id, model])).values()).sort((a, b) => a.name.localeCompare(b.name))
}

export function parseHfsyMarketplaceCatalog(payload: unknown): CatalogModel[] {
  if (!payload || typeof payload !== 'object') return []
  const root = payload as { success?: unknown; data?: unknown }
  if (root.success !== true || !Array.isArray(root.data)) return []
  const models: CatalogModel[] = []
  for (const row of root.data) {
    if (!row || typeof row !== 'object') continue
    const item = row as Record<string, unknown>
    const id = String(item.model_name ?? item.model ?? item.id ?? '').trim()
    const tags = Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string') : typeof item.tags === 'string' ? [item.tags] : []
    const groups = Array.isArray(item.enable_groups) ? item.enable_groups.filter((group) => typeof group === 'string' && group.trim()) : []
    const endpoints = Array.isArray(item.supported_endpoint_types) ? item.supported_endpoint_types : []
    const tagText = tags.join(' ')
    const capability: ModelCapability = /视频/.test(tagText) ? 'video' : /图片|图像/.test(tagText) ? 'image' : /文本/.test(tagText) ? 'text' : /音频|语音/.test(tagText) ? 'audio' : readDeclaredCapability(item, id)
    const name = String(item.name ?? item.display_name ?? item.displayName ?? id)
    if (!id || isRemovedModel({ id, name }) || capability === 'unknown' || groups.length === 0 || endpoints.length === 0 || !readModelAvailability(item)) continue
    let constraints: Record<string, unknown> = {}
    try { const parsed = typeof item.constraints === 'string' ? JSON.parse(item.constraints) : item.constraints; constraints = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {} } catch { /* missing or malformed optional metadata */ }
    const numeric = (key: string) => { const n = Number(constraints?.[key]); return constraints?.[key] !== undefined && Number.isFinite(n) ? n : undefined }
    const metadata = readModelMetadata({
      description:item.description,
      sourceUrl:`https://apigo.hfsyapi.cn/pricing/model?name=${encodeURIComponent(id)}`,
      fetchedAt:new Date().toISOString(),
      price:Number(item.quota_type) === 1 && typeof item.model_price === 'number' ? { amount:item.model_price, currency:'CNY', unit:item.price_per_second_display === true ? 'second' : 'request' } : undefined,
      limits:{ images:numeric('image_upload_limit'), videos:numeric('video_upload_limit'), audios:numeric('audio_upload_limit'), prompt:numeric('prompt_max_length'), maxImageBytes:numeric('image_upload_total_max_size'), maxAssets:numeric('total_upload_limit'), durations:constraints.video_duration_options, ratios:constraints.aspect_ratio_options, resolutions:constraints.video_resolution_options ?? constraints.image_output_resolution_options },
    })
    models.push({ id, name: id, capability, ...(metadata ? { metadata } : {}) })
  }
  return Array.from(new Map(models.map((model) => [model.id, model])).values()).sort((a, b) => a.name.localeCompare(b.name))
}

// BEGIN HFSY PUBLIC SNAPSHOT — generated by scripts/sync-hfsy-catalog.mjs
export const HFSY_PUBLIC_CATALOG_CHECKED_AT = '2026-12-17T00:00:00Z'
const HFSY_PUBLIC_METADATA: Record<string, ModelMetadata> = {
  "deepseek-v4-pro": {"description":"DeepSeek-V4-Pro 是DeepSeek推出的高性能开源大模型，具备顶尖推理与Agent能力，支持超长上下文，适配国产昇腾芯片，性价比极高","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=deepseek-v4-pro","fetchedAt":"2026-12-17T00:00:00Z"},
  "deepseek-v4.1-flash": {"description":"DeepSeek 新架构家族里最小的模型，原生支持图像理解。采用因果编码器-解码器结构，KV 缓存只有 V4 Flash 的 13%–25%，推理更快、吞吐更高，支持 1M 上下文。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=deepseek-v4.1-flash","fetchedAt":"2026-12-17T00:00:00Z"},
  "deepseek-v4.1-flash-pj": {"sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=deepseek-v4.1-flash-pj","fetchedAt":"2026-12-17T00:00:00Z"},
  "doubao-seedance-2.0": {"description":"豆包大模型团队推出的新一代专业级多模态创作视频模型 Seedance 2.0，支持图像、视频、音频等多模态作为参考输入生成视频，还具备视频编辑、延长等能力，能高精度还原各类细节并稳定角色特征，具备极致拟真的视听稳定性，深度适配商业广告、影视制作与社交媒体营销等各大核心场景","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=Doubao-Seedance-2.0","fetchedAt":"2026-12-17T00:00:00Z","limits":{"images":9,"videos":3,"audios":3,"maxImageBytes":209715200,"maxAssets":15,"ratios":["16:9","9:16","1:1","4:3","3:4","21:9"],"resolutions":["480p","720p","1080p","4k"]}},
  "doubao-seedance-2.0-fast": {"description":"Seedance 2.0 fast是豆包大模型团队推出的新一代多模态视频创作模型，它继承了Seedance 2.0模型的核心功能和优势，生成速度更快","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=Doubao-Seedance-2.0-fast","fetchedAt":"2026-12-17T00:00:00Z","limits":{"images":9,"videos":3,"audios":3,"maxImageBytes":209715200,"maxAssets":15,"ratios":["16:9","9:16","1:1","4:3","3:4","21:9"],"resolutions":["480p","720p"]}},
  "doubao-seedance-2.0-mini": {"description":"Seedance 2.0 mini 是面向更广泛视频生成需求推出的新一代高性价比视频生成模型。在保持竞争力效果的同时，将视频生成能力带入更低门槛、更高频、更规模化的应用场景","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=Doubao-Seedance-2.0-mini","fetchedAt":"2026-12-17T00:00:00Z","limits":{"images":9,"videos":3,"audios":3,"maxImageBytes":209715200,"maxAssets":15,"ratios":["16:9","9:16","1:1","4:3","3:4","21:9"],"resolutions":["480p","720p"]}},
  "doubao-seedance-2.5": {"description":"Seedance 2.5 是豆包大模型团队推出的新一代多模态视频创作模型，已迈入“长叙事、强参考、准编辑、多语言”的工业级新阶段。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=Doubao-Seedance-2.5","fetchedAt":"2026-12-17T00:00:00Z","limits":{"images":30,"videos":10,"audios":10,"maxImageBytes":209715200,"maxAssets":50,"ratios":["16:9","9:16","1:1","4:3","3:4","21:9"],"resolutions":["480p","720p","1080p"]}},
  "glm-5.3": {"description":"glm-5.3是智谱迄今编程能力最强的模型，在内部自建体感评测中较GLM-5.2提升50%；网络安全能力：在白盒代码审查与漏洞发现等安全任务中，GLM-5.3的表现持平Mythos 5，展现出面向网络安全防御场景的强大潜力。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=glm-5.3","fetchedAt":"2026-12-17T00:00:00Z"},
  "happywan-1080": {"description":"50+10+10，时长范围4 ~ 45s，参考视频时长不超过输出时长","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-1080","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.6,"currency":"CNY","unit":"second"},"limits":{"images":50,"videos":10,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "happywan-1080-fixed-nv": {"description":"特价, 50+0+10, 4~45s","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-1080-fixed-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":16.6,"currency":"CNY","unit":"request"},"limits":{"images":50,"videos":0,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "happywan-1080-nv": {"description":"50+0+10，时长范围4 ~ 45s，参考视频时长不超过输出时长","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-1080-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.42,"currency":"CNY","unit":"second"},"limits":{"images":50,"videos":0,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "happywan-480": {"description":"50+10+10，时长范围4 ~ 45s，参考视频时长不超过输出时长","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-480","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.15,"currency":"CNY","unit":"second"},"limits":{"images":50,"videos":10,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "happywan-480-fixed-nv": {"description":"特价，50+0+10, 4~45s","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-480-fixed-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":3.9,"currency":"CNY","unit":"request"},"limits":{"images":50,"videos":0,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "happywan-480-nv": {"description":"50+0+10，时长范围4 ~ 45s，参考视频时长不超过输出时长","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-480-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.1,"currency":"CNY","unit":"second"},"limits":{"images":50,"videos":0,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "happywan-720": {"description":"50+10+10，时长范围4 ~ 45s，参考视频时长不超过输出时长","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-720","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.3,"currency":"CNY","unit":"second"},"limits":{"images":50,"videos":10,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "happywan-720-fixed-nv": {"description":"特价, 50+0+10, 4~45s","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-720-fixed-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":8.9,"currency":"CNY","unit":"request"},"limits":{"images":50,"videos":0,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "happywan-720-nv": {"description":"50+0+10，时长范围4 ~ 45s，参考视频时长不超过输出时长","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=happywan-720-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.22,"currency":"CNY","unit":"second"},"limits":{"images":50,"videos":0,"audios":10,"prompt":15000,"maxAssets":50,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "kimi-k3.1-pro": {"description":"Kimi K3.1 系列的首个模型，也是 Kimi 迄今能力最强的旗舰模型：3 万亿级参数，原生支持视觉理解，100 万 token 上下文窗口，代码、3D 创作、金融研究与建模等能力显著提升。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=kimi-k3.1-pro","fetchedAt":"2026-12-17T00:00:00Z"},
  "kling-4.5-1080": {"description":"kling-4.5, 1080p, 4~45s,支持首尾帧模式。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=kling-4.5-1080","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.72,"currency":"CNY","unit":"second"},"limits":{"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "kling-4.5-480": {"description":"kling-4.5, 480p, 4~45s,支持首尾帧模式。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=kling-4.5-480","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.24,"currency":"CNY","unit":"second"},"limits":{"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "minimax-h3": {"description":"分辨率：720p，画面比例：9:16、16:9，支持9图；⚠️（参数至少包含一张图片）3音频，5~15秒。海螺最新通用全模态生成系统，专攻商业内容生产场景。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=minimax-h3","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.6,"currency":"CNY","unit":"request"},"limits":{"images":9,"audios":3,"prompt":10000}},
  "minimax-m4": {"description":"采用 68 层 MoE 架构，总参 2.74 万亿、每 Token 激活 660 亿，支持 100 万 Token 上下文；原生多模态，可接收文本、图像、视频，并输出文本。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=MiniMax-M4","fetchedAt":"2026-12-17T00:00:00Z"},
  "sd-2-fast-480": {"description":"支持480P，4s～15s。支持图像、视频、音频多种模态作为参考输入生成视频，可高精度还原物品细节、材质、音色、视效风格、运镜等，角色特征亦可稳定保持，赋予创作者如同导演般的掌控权。该模型特别适合短视频创作、广告宣传、动画制作、教育科普等多种场景，能生成流畅自然、细节丰富的视频作品。VIP版本提供专属加速通道，生成速度提升50%，画质达到4K级别，是内容创作者和企业用户的理想选择。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2-fast-480","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.15,"currency":"CNY","unit":"second"},"limits":{"images":9,"videos":3,"audios":3,"prompt":10000,"maxImageBytes":209715200,"maxAssets":12,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2-fast-720": {"description":"支持720P，4s～15s。支持图像、视频、音频多种模态作为参考输入生成视频，可高精度还原物品细节、材质、音色、视效风格、运镜等，角色特征亦可稳定保持，赋予创作者如同导演般的掌控权。该模型特别适合短视频创作、广告宣传、动画制作、教育科普等多种场景，能生成流畅自然、细节丰富的视频作品。VIP版本提供专属加速通道，生成速度提升50%，画质达到4K级别，是内容创作者和企业用户的理想选择。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2-fast-720","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.24,"currency":"CNY","unit":"second"},"limits":{"images":9,"videos":3,"audios":3,"prompt":10000,"maxImageBytes":209715200,"maxAssets":12,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2-mini-480": {"description":"480P，9+3+3  轻量化视频生成模型，支持文生视频与图生视频，可搭载音频。采用极简架构，生成速度极快、成本极低。适合快速验证创意、批量内容生产、日常短视频等对速度和成本敏感的轻量级场景。轻量化视频生成模型，支持文生视频与图生视频，可搭载音频。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2-mini-480","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.09,"currency":"CNY","unit":"second"},"limits":{"images":9,"videos":3,"audios":3,"prompt":10000,"maxImageBytes":209715200,"maxAssets":12,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2-mini-720": {"description":"720P，9+3+3 轻量化视频生成模型，支持文生视频与图生视频，可搭载音频。采用极简架构，生成速度极快、成本极低。适合快速验证创意、批量内容生产、日常短视频等对速度和成本敏感的轻量级场景。轻量化视频生成模型，支持文生视频与图生视频，可搭载音频。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2-mini-720","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.19,"currency":"CNY","unit":"second"},"limits":{"images":9,"videos":3,"audios":3,"prompt":10000,"maxImageBytes":209715200,"maxAssets":12,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2-vip-1080": {"description":"2.0，1080P，9图片+3视频+3音频，支持4s～15s专业级视频生成模型.","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2-vip-1080","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.7,"currency":"CNY","unit":"second"},"limits":{"images":9,"videos":3,"audios":3,"prompt":10000,"maxImageBytes":209715200,"maxAssets":12,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2-vip-480": {"description":"满血2.0，480P , 9图片+3视频+3音频，480P，4s～15s。支持图像、视频、音频多种模态作为参考输入生成视频，可高精度还原物品细节、材质、音色、视效风格、运镜等，角色特征亦可稳定保持，赋予创作者如同导演般的掌控权。该模型特别适合短视频创作、广告宣传、动画制作、教育科普等多种场景，能生成流畅自然、细节丰富的视频作品。VIP版本提供专属加速通道，生成速度提升50%，画质达到4K级别，是内容创作者和企业用户的理想选择。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2-vip-480","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.25,"currency":"CNY","unit":"second"},"limits":{"images":9,"videos":3,"audios":3,"prompt":10000,"maxImageBytes":209715200,"maxAssets":12,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2-vip-4k": {"description":"2.0，4k，9图片+3视频+3音频，支持4s～15s专业级视频生成模型.","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2-vip-4k","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":1.65,"currency":"CNY","unit":"second"},"limits":{"images":9,"videos":3,"audios":3,"prompt":10000,"maxImageBytes":209715200,"maxAssets":12,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2-vip-720": {"description":"满血2.0，720P，9图片+3视频+3音频，支持4s～15s专业级视频生成模型，面向内容创作者与企业用户。支持文生视频与图生视频双重模式，可搭载音频，可通过参考图片锁定多角色形象贯穿全片，支持分镜头脚本、台词对白、旁白 OS 等高级语法。VIP 版本画质表现更稳定，画质细节更丰富，适合短剧制作、广告宣传、剧情类短视频、电影级内容创作等专业级场景。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2-vip-720","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.45,"currency":"CNY","unit":"second"},"limits":{"images":9,"videos":3,"audios":3,"prompt":10000,"maxImageBytes":209715200,"maxAssets":12,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2.5-1080": {"description":"最长生成30s，分辨率4k，，30+10+10","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-1080","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":1.4,"currency":"CNY","unit":"second"},"limits":{"images":30,"videos":10,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2.5-1080-final": {"description":"sd-2.5-1080-final，sd-2.5-480-draft的正片模型，根据草稿模型返回的草稿任务id，生成正片。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-1080-final","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":1.4,"currency":"CNY","unit":"second"}},
  "sd-2.5-1080-nv": {"description":"1080p ，不支持视频参考, 30+0+10","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-1080-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":1.4,"currency":"CNY","unit":"second"},"limits":{"images":30,"videos":0,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "sd-2.5-480": {"description":"此模型支持最长生成30s，分辨率480P，目前最强大的视频模型，按秒计费，30图片+10视频+10音频","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-480","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.45,"currency":"CNY","unit":"second"},"limits":{"images":30,"videos":10,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2.5-480-draft": {"description":"30+10+10 ,4~30s, sd2.5 草稿模型，返回草稿任务id后配合，sd-2.5-1080-final模型，可以生成正片。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-480-draft","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.45,"currency":"CNY","unit":"second"}},
  "sd-2.5-480-fixed": {"description":"按次 ,30s，480p,30+10+10 满血","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-480-fixed","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":4.5,"currency":"CNY","unit":"request"},"limits":{"images":30,"videos":10,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2.5-480-fixed-nv": {"sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-480-fixed-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":3.5,"currency":"CNY","unit":"request"}},
  "sd-2.5-480-nv": {"description":"此模型支持最长生成30s，分辨率480P，按秒计费，30+0+10 ,不可传视频","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-480-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.45,"currency":"CNY","unit":"second"},"limits":{"images":30,"videos":0,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2.5-4k": {"description":"最长生成30s，分辨率4k，，30+10+10","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-4k","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":2,"currency":"CNY","unit":"second"},"limits":{"images":30,"videos":10,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2.5-4k-nv": {"description":"4k ，不支持视频参考,30+0+10","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-4k-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":2,"currency":"CNY","unit":"second"},"limits":{"images":30,"videos":0,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "sd-2.5-720": {"description":"此模型支持最长生成30s，分辨率720P，目前最强大的视频模型，按秒计费，30图片+10视频+10音频","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-720","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.75,"currency":"CNY","unit":"second"},"limits":{"images":30,"videos":10,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "sd-2.5-720-nv": {"description":"此模型支持最长生成30s，分辨率720P，按秒计费，30+0+10 ,不可传视频","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-720-nv","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.75,"currency":"CNY","unit":"second"},"limits":{"images":30,"videos":0,"audios":10,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9"]}},
  "sd-2.5-flash-480": {"description":"Seedance-2.5-flash 480P, 10图片+5视频+5音频，4s～30s。支持图像、视频、音频多种模态作为参考输入生成视频是兼顾专业级视听效果与高性价比的多模态视频创作模型，为专业创作者与企业客户提供品质、效率与成本更均衡的视频生产能力\n模型最大化保留 Seedance 2.5 的创作能力，支持单段 30 秒视频生成，单次可输入 最多 10 张图片、5 段视频与 5 段音频，提供 480p。凭借出色的多模态参考、视频编辑与指令遵循能力，精准响应创作意图，提升复杂创意表达的可控性\n在接近旗舰模型效果的基础上，Seedance 2.5 flash 生成速度翻倍，生成成本降低约 34%，为广告、影视等内容的创意迭代与规模化制作提供更高性价比的选择","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=sd-2.5-flash-480","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.25,"currency":"CNY","unit":"second"},"limits":{"images":10,"videos":5,"audios":5,"prompt":10000,"maxImageBytes":209715200,"ratios":["9:16","3:4","1:1","4:3","16:9","21:9"]}},
  "seed-audio-1.5": {"description":"seed-audio-1.5，即梦最先进的音频模型。支持 音频/视频 或者 1张图片参考","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=seed-audio-1.5","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":1.4,"currency":"CNY","unit":"request"}},
  "seedream-5.5-1.5k": {"description":"Seedream 5.5 支持1.5k 10张参考图，是字节跳动 Seed 团队 发布的旗舰多模态图像生成模型，面向商业设计、生产级视觉创作，主打设计可控性","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=seedream-5.5-1.5k","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.1,"currency":"CNY","unit":"request"},"limits":{"images":6,"prompt":5000,"maxImageBytes":26214400,"ratios":["1:1","9:16","16:9","4:3","3:4","21:9"],"resolutions":["1.5K"]}},
  "seedream-5.5-2k": {"description":"Seedream 5.5 支持2k 10张参考图，是字节跳动 Seed 团队 发布的旗舰多模态图像生成模型，面向商业设计、生产级视觉创作，主打设计可控性","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=seedream-5.5-2k","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.2,"currency":"CNY","unit":"request"},"limits":{"images":6,"prompt":5000,"maxImageBytes":26214400,"ratios":["1:1","9:16","16:9","4:3","3:4","21:9"],"resolutions":["2K"]}},
  "seedream-5.5-3k": {"description":"Seedream 5.5 支持3k 10张参考图，是字节跳动 Seed 团队 发布的旗舰多模态图像生成模型，面向商业设计、生产级视觉创作，主打设计可控性","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=seedream-5.5-3k","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.4,"currency":"CNY","unit":"request"},"limits":{"images":6,"prompt":5000,"maxImageBytes":26214400,"ratios":["1:1","9:16","16:9","4:3","3:4","21:9"],"resolutions":["3K"]}},
  "video-upscale": {"description":"视频超分模型，将视频超分到 720p,1080p,4k分辨率","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=video-upscale","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.05,"currency":"CNY","unit":"second"},"limits":{"images":0,"videos":1,"audios":0}},
  "wan-3.0-480": {"description":"wan-3.0-480，10图片+5音频,  Wan3.0 是阿里通义实验室推出的新一代**All‑in‑One 全能 AI 视频生成模型**，支持2-30s 长视频输出。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=wan-3.0-480","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.3,"currency":"CNY","unit":"second"},"limits":{"images":10,"audios":5,"prompt":5000,"maxImageBytes":26214400,"ratios":["9:16","16:9","1:1","3:4","4:3"]}},
  "wan-3.0-720": {"description":"wan-3.0-720，10图片+5音频,  Wan3.0 是阿里通义实验室推出的新一代**All‑in‑One 全能 AI 视频生成模型**，支持2-30s 长视频输出。","sourceUrl":"https://www.hfsyapi.cn/pricing/model?name=wan-3.0-720","fetchedAt":"2026-12-17T00:00:00Z","price":{"amount":0.55,"currency":"CNY","unit":"second"},"limits":{"images":10,"audios":5,"prompt":5000,"maxImageBytes":26214400,"ratios":["9:16","16:9","1:1","3:4","4:3"]}},
}
// END HFSY PUBLIC SNAPSHOT

/** Reviewed public metadata; this snapshot never grants account access. */
export function hfsyCatalogMetadata(id: string): ModelMetadata | undefined {
  return readModelMetadata(HFSY_PUBLIC_METADATA[id.trim().toLowerCase()])
}
export function reviewedHfsyModels(): CatalogModel[] {
  return Object.entries(HFSY_PUBLIC_METADATA).filter(([id]) => !isRemovedModel({ id })).map(([id, metadata]) => ({ id, name: id, capability: inferModelCapability(id), metadata: readModelMetadata(metadata) }))
}

export function listedVideoCost(metadata:ModelMetadata|undefined,seconds:number,count=1) {
  const price=metadata?.price
  if(!price)return null
  const total=price.amount*Math.max(1,count)*(price.unit==='second'?seconds:1)
  return {label:'约 ¥'+total.toFixed(2),title:'公开标价 ¥'+price.amount+' / '+(price.unit==='second'?'秒':'条')+'；预计 '+count+' 条，实际费用以账号分组和厂商调用日志为准'}
}
