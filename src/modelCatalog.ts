import type { ModelCapability } from './store'

export type ModelMetadata = {
  description?: string
  sourceUrl?: string
  fetchedAt?: string
  price?: { amount: number; currency: 'CNY'; unit: 'second' | 'request' }
  limits?: { images?: number; videos?: number; audios?: number; prompt?: number; maxImageBytes?: number; durations?: number[]; ratios?: string[]; resolutions?: string[] }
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
    for (const key of ['images','videos','audios','prompt','maxImageBytes'] as const) if (typeof row.limits[key] === 'number' && Number.isFinite(row.limits[key]) && row.limits[key]! >= 0) limits[key] = row.limits[key]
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
  if (model.capability === 'video') return /^(?:sd-|happywan-|wan(?:[-.\d]|$))/.test(id) || id === 'video-upscale'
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
      limits:{ images:numeric('image_upload_limit'), videos:numeric('video_upload_limit'), audios:numeric('audio_upload_limit'), prompt:numeric('prompt_max_length'), maxImageBytes:numeric('image_upload_total_max_size'), durations:constraints.video_duration_options, ratios:constraints.aspect_ratio_options, resolutions:constraints.video_resolution_options ?? constraints.image_output_resolution_options },
    })
    models.push({ id, name: id, capability, ...(metadata ? { metadata } : {}) })
  }
  return Array.from(new Map(models.map((model) => [model.id, model])).values()).sort((a, b) => a.name.localeCompare(b.name))
}

/** Public HFSY snapshot (2026-12-08), used only for IDs returned by the account. */
export function hfsyFixedWanMetadata(id:string):ModelMetadata|undefined {
  const amount:Record<string,number>={'happywan-480-fixed-nv':3.9,'happywan-720-fixed-nv':8.9,'happywan-1080-fixed-nv':16.6}
  if(amount[id]===undefined)return
  return {description:'按条计费，支持 4–45 秒视频、最多 50 张图片和 10 段音频；不接收参考视频，素材合计最多 50 个。',sourceUrl:'https://www.hfsyapi.cn/docs/api?model='+encodeURIComponent(id),fetchedAt:'2026-12-08T00:00:00Z',price:{amount:amount[id],currency:'CNY',unit:'request'},limits:{images:50,videos:0,audios:10,prompt:15000,ratios:['9:16','3:4','1:1','4:3','16:9'],durations:Array.from({length:42},(_,i)=>i+4)}}
}

export function listedVideoCost(metadata:ModelMetadata|undefined,seconds:number,count=1) {
  const price=metadata?.price
  if(!price)return null
  const total=price.amount*Math.max(1,count)*(price.unit==='second'?seconds:1)
  return {label:'约 ¥'+total.toFixed(2),title:'公开标价 ¥'+price.amount+' / '+(price.unit==='second'?'秒':'条')+'；预计 '+count+' 条，实际费用以账号分组和厂商调用日志为准'}
}
