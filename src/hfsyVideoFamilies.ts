import type { ApiModelConfig } from './store'
import { hfsyCatalogMetadata } from './modelCatalog'

export type HfsyVideoResolution = '480p' | '720p' | '1080p' | '4k'
export type HfsyReferenceScope = 'images-audio' | 'with-video'
type Variant = { id: string; resolution: HfsyVideoResolution; scope?: HfsyReferenceScope; billing?: 'second'|'request' }
export type HfsyVideoFamily = { id: string; name: string; brand: string; variants: readonly Variant[] }
const variants = (prefix: string, resolutions: readonly HfsyVideoResolution[], dual = false): Variant[] => resolutions.flatMap(resolution => {
  const id = `${prefix}-${resolution.replace('p','')}`
  return dual ? [{ id: `${id}-nv`, resolution, scope: 'images-audio' as const }, { id, resolution, scope: 'with-video' as const }] : [{ id, resolution }]
})

/** User-approved HFSY routes. Do not infer new IDs or grant account access from this list. */
export const HFSY_VIDEO_FAMILIES: readonly HfsyVideoFamily[] = [
  { id: 'seedance-2-fast', name: 'SeeDance 2.0 Fast', brand: 'SeeDance', variants: variants('sd-2-fast', ['480p','720p']) },
  { id: 'seedance-2-vip', name: 'SeeDance 2.0 VIP', brand: 'SeeDance', variants: variants('sd-2-vip', ['480p','720p','1080p','4k']) },
  { id: 'seedance-2.5', name: 'SeeDance 2.5', brand: 'SeeDance', variants: [...variants('sd-2.5', ['480p','720p','1080p','4k']).map(v=>({...v,scope:'with-video' as const})),{id:'sd-2.5-480-fixed',resolution:'480p',scope:'with-video',billing:'request'},{id:'sd-2.5-480-fixed-nv',resolution:'480p',scope:'images-audio',billing:'request'}] },
  { id: 'seedance-2.5-flash', name: 'SeeDance 2.5 Flash', brand: 'SeeDance', variants: variants('sd-2.5-flash', ['480p']) },
  { id: 'seedance-2.6', name: 'SeeDance 2.6', brand: 'SeeDance', variants: variants('sd-2.6', ['720p','1080p','4k'], true) },
  { id: 'seedance-2.6-flash', name: 'SeeDance 2.6 Flash', brand: 'SeeDance', variants: [{id:'sd-2.6-flash-480',resolution:'480p',scope:'with-video'},...variants('sd-2.6-flash', ['720p','1080p'], true),{id:'sd-2.6-flash-480-fixed',resolution:'480p',scope:'with-video',billing:'request'},{id:'sd-2.6-flash-720-fixed',resolution:'720p',scope:'with-video',billing:'request'}] },
  { id: 'kling-4.5', name: 'Kling 4.5', brand: 'Kling', variants: variants('kling-4.5', ['480p','1080p']) },
  { id: 'happywan', name: 'HappyWan', brand: 'HappyWan', variants: variants('happywan', ['480p','720p','1080p'], true) },
  { id: 'wan-3.0', name: 'Wan 3.0', brand: 'Wan', variants: variants('wan-3.0', ['480p','720p']) },
  ...(['','-edit','-extend'] as const).map(suffix => ({id:'muse-video-2.0'+suffix,name:'Muse Video 2.0'+(suffix==='-edit'?' · 编辑':suffix==='-extend'?' · 续写':''),brand:'Meta',variants:[{id:'muse-video-2.0'+suffix,resolution:'720p' as const}]})),
  { id: 'minimax-h3', name: 'MiniMax H3', brand: 'MiniMax', variants: [{ id: 'minimax-h3', resolution: '720p' }] },
]
const byId = new Map(HFSY_VIDEO_FAMILIES.flatMap(family => family.variants.map(variant => [variant.id, { family, variant }] as const)))
export function hfsyVideoVariant(id: string) { return byId.get(id.trim().toLowerCase()) }
export function hfsyVideoHasFrameFields(id: string) {
  const family = hfsyVideoVariant(id)?.family.id
  return family === 'seedance-2.5' || family === 'seedance-2.5-flash' || family === 'happywan' || family === 'kling-4.5'
}
export function isHfsyVideoBase(baseUrl: string) {
  try { const url = new URL(baseUrl); return url.protocol === 'https:' && !url.username && !url.password && !url.port && /^(?:(?:www|api|apigo)\.)?hfsyapi\.cn$/i.test(url.hostname) } catch { return false }
}
export function hfsyVideoFamily(baseUrl: string, id: string) { return isHfsyVideoBase(baseUrl) ? hfsyVideoVariant(id)?.family : undefined }
export function hfsyVideoName(baseUrl: string, id: string, fallback: string) { return hfsyVideoFamily(baseUrl,id)?.name ?? fallback }

/** Enable only account-returned, priced IDs; never append snapshot-only routes. */
export function manageHfsyVideoModels(baseUrl: string, models: ApiModelConfig[]) {
  if (!isHfsyVideoBase(baseUrl)) return models
  let changed = false
  const next = models.map(model => {
    // Text-family restoration must not undo an explicit user opt-out.
    if (model.capability === 'text' && !hfsyVideoVariant(model.id) && model.manuallyEnabled === false) return model
    const metadata = model.metadata?.price ? model.metadata : hfsyCatalogMetadata(model.id)
    const price = metadata?.price
    const managedOther = model.id === 'video-upscale' || model.capability === 'text' || model.capability === 'audio'
      || (model.capability === 'image' && price && Number.isFinite(price.amount) && price.amount >= 0 && price.currency === 'CNY')
    if (managedOther && !hfsyVideoVariant(model.id)) {
      if (model.enabled && model.manuallyEnabled === true && (model.capability !== 'image' || model.metadata?.price)) return model
      changed = true
      return { ...model, metadata: model.capability === 'image' ? metadata : model.metadata, enabled: true, manuallyEnabled: true }
    }
    if (!hfsyVideoVariant(model.id) || !price || !Number.isFinite(price.amount) || price.amount < 0 || price.currency !== 'CNY' || !['second','request'].includes(price.unit)) return model
    if (model.capability === 'video' && model.enabled && model.manuallyEnabled === true && model.metadata?.price) return model
    changed = true
    return { ...model, capability: 'video' as const, metadata, enabled: true, manuallyEnabled: true }
  })
  return changed ? next : models
}

/** Display groups never merge distinct protocols or change the submitted model ID. */
export function hfsyModelBrand(baseUrl: string, id: string): string | undefined {
  if (!isHfsyVideoBase(baseUrl)) return undefined
  const value = id.toLowerCase()
  if (/^mj(?:[-_]|$)|midjourney/.test(value)) return 'Midjourney'
  if (/gpt|o[134]-|chatgpt/.test(value)) return 'OpenAI'
  if (/claude/.test(value)) return 'Anthropic · Claude'
  if (/nano.?banana|gemini|imagen/.test(value)) return 'Google'
  if (/seedream|seed-|doubao/.test(value)) return '字节跳动'
  if (/deepseek/.test(value)) return 'DeepSeek'
  if (/qwen/.test(value)) return '阿里云 · Qwen'
  if (/grok/.test(value)) return 'xAI · Grok'
  if (/glm/.test(value)) return '智谱 · GLM'
  if (/kimi/.test(value)) return '月之暗面 · Kimi'
  if (/minimax/.test(value)) return 'MiniMax'
  return '其他模型'
}
export function groupHfsyModelChoices<T extends VideoChoice>(choices: readonly T[]): T[] {
  const ordered = choices.filter(choice => isHfsyVideoBase(choice.connection.baseUrl)).sort((a,b) =>
    a.connection.id.localeCompare(b.connection.id) || hfsyModelBrand(a.connection.baseUrl,a.model.id)!.localeCompare(hfsyModelBrand(b.connection.baseUrl,b.model.id)!, 'en')
      || a.model.id.localeCompare(b.model.id, 'en', { numeric: true }))
  let index = 0
  return choices.map(choice => isHfsyVideoBase(choice.connection.baseUrl) ? ordered[index++] : choice)
}

export type VideoChoice = { connection: { id: string; baseUrl: string }; model: ApiModelConfig }
const priced = (model: ApiModelConfig) => {
  const price = model.metadata?.price ?? hfsyCatalogMetadata(model.id)?.price
  return model.enabled && model.capability === 'video' && Boolean(price && Number.isFinite(price.amount) && price.amount >= 0 && price.currency === 'CNY' && ['second','request'].includes(price.unit))
}
export function hfsyFamilyChoices<T extends VideoChoice>(choices: readonly T[], selected: T) {
  const family = hfsyVideoFamily(selected.connection.baseUrl,selected.model.id)
  return family ? choices.filter(choice => choice.connection.id === selected.connection.id && priced(choice.model) && hfsyVideoFamily(choice.connection.baseUrl,choice.model.id)?.id === family.id) : []
}
export function hfsyFamilyResolutions<T extends VideoChoice>(choices: readonly T[], selected: T, scope = hfsyVideoVariant(selected.model.id)?.variant.scope) {
  const family = hfsyVideoFamily(selected.connection.baseUrl,selected.model.id)
  if (!family) return undefined
  const available = new Set(hfsyFamilyChoices(choices,selected).map(choice => choice.model.id))
  return [...new Set(family.variants.filter(variant => variant.scope === scope && (variant.billing??'second')===(hfsyVideoVariant(selected.model.id)?.variant.billing??'second') && available.has(variant.id)).map(variant => variant.resolution))]
}
export function resolveHfsyVideoChoice<T extends VideoChoice>(choices: readonly T[], selected: T, resolution?: string, scope = hfsyVideoVariant(selected.model.id)?.variant.scope, billing = hfsyVideoVariant(selected.model.id)?.variant.billing ?? 'second') {
  const family = hfsyVideoFamily(selected.connection.baseUrl,selected.model.id)
  if (!family) return selected
  const variant = family.variants.find(variant => variant.resolution === resolution && variant.scope === scope && (variant.billing??'second')===billing)
  return variant ? hfsyFamilyChoices(choices,selected).find(choice => choice.model.id === variant.id) : undefined
}

/** Display one representative per account/family; task data continues to use the real IDs. */
export function groupVideoModelChoices<T extends VideoChoice>(choices: readonly T[], preferredKeys: readonly string[] = []): Array<T & { family?: HfsyVideoFamily; familyChoices?: T[] }> {
  const output: Array<T & { family?: HfsyVideoFamily; familyChoices?: T[] }> = []
  const seen = new Set<string>()
  for (const choice of choices) {
    if (!isHfsyVideoBase(choice.connection.baseUrl)) { output.push(choice); continue }
    const family = hfsyVideoFamily(choice.connection.baseUrl,choice.model.id)
    if (!family || !priced(choice.model)) continue
    const key = `${choice.connection.id}\n${family.id}`
    if (seen.has(key)) continue
    seen.add(key)
    const familyChoices = hfsyFamilyChoices(choices,choice)
    const ordered = family.variants.flatMap(variant => familyChoices.filter(item => item.model.id === variant.id))
    const representative = ordered.find(item => preferredKeys.includes(`${item.connection.id}::${item.model.id}`))
      ?? ordered.find(item => hfsyVideoVariant(item.model.id)?.variant.resolution === '720p' && hfsyVideoVariant(item.model.id)?.variant.scope !== 'with-video')
      ?? ordered.find(item => hfsyVideoVariant(item.model.id)?.variant.scope !== 'with-video') ?? ordered[0]
    output.push({ ...representative, model: { ...representative.model, name: family.name }, family, familyChoices })
  }
  const sorted = output.filter(item => item.family).sort((a,b) => HFSY_VIDEO_FAMILIES.indexOf(a.family!) - HFSY_VIDEO_FAMILIES.indexOf(b.family!))
  let index = 0
  return output.map(item => item.family ? sorted[index++] : item)
}

/** Keep full model data for existing plans; group only each selector's visible options. */
export function groupVideoModelOptions<T extends { key: string; name: string; videoParameters?: { baseUrl?: string; modelId?: string } }>(options: readonly T[], preferredKey?: string): T[] {
  const wrapped = options.map(option => ({
    original: option, connection: { id: option.key.split('::')[0], baseUrl: option.videoParameters?.baseUrl ?? '' },
    model: { id: option.videoParameters?.modelId ?? option.key.split('::')[1] ?? option.key, name: option.name, capability: 'video' as const, enabled: true },
  }))
  return groupVideoModelChoices(wrapped,preferredKey ? [preferredKey] : []).map(choice => ({ ...choice.original, name: choice.family?.name ?? choice.original.name }))
}

export const HFSY_IMAGE_FAMILIES = [
 {name:'Seedream 5.5',variants:[{id:'seedream-5.5-1.5k',resolutions:['1.5K']},{id:'seedream-5.5-2k',resolutions:['2K']},{id:'seedream-5.5-3k',resolutions:['3K']}]},
 {name:'GPT Image 2 Pro',variants:[{id:'gpt-image-2pro',resolutions:['2K']},{id:'gpt-image-2pro-4k',resolutions:['4K']}]},
 {name:'Nano Banana 3',variants:[{id:'nano-banana-3',resolutions:['1K','2K','4K']},{id:'nano-banana-3-8k',resolutions:['8K']}]},
] as const
export function hfsyImageFamily(baseUrl:string,id:string){return isHfsyVideoBase(baseUrl)?HFSY_IMAGE_FAMILIES.find(f=>f.variants.some(v=>v.id===id)):undefined}
export function hfsyImageName(baseUrl:string,id:string,fallback:string){return hfsyImageFamily(baseUrl,id)?.name??fallback}
export function hfsyImageResolutions<T extends VideoChoice>(choices:readonly T[],selected:T){const family=hfsyImageFamily(selected.connection.baseUrl,selected.model.id);if(!family)return undefined;const ids=new Set(choices.filter(c=>c.connection.id===selected.connection.id&&c.model.enabled&&c.model.capability==='image').map(c=>c.model.id));return family.variants.flatMap(v=>ids.has(v.id)?[...v.resolutions]:[])}
export function resolveHfsyImageChoice<T extends VideoChoice>(choices:readonly T[],selected:T,resolution:string){const family=hfsyImageFamily(selected.connection.baseUrl,selected.model.id);if(!family)return selected;const variant=family.variants.find(v=>(v.resolutions as readonly string[]).includes(resolution));return choices.find(c=>c.connection.id===selected.connection.id&&c.model.id===variant?.id&&c.model.enabled&&c.model.capability==='image')}
export function groupHfsyImageChoices<T extends VideoChoice>(choices:readonly T[],preferredKey?:string):T[]{const seen=new Set<string>();return groupHfsyModelChoices(choices).flatMap(choice=>{const family=hfsyImageFamily(choice.connection.baseUrl,choice.model.id);if(!family)return[choice];const key=choice.connection.id+'::'+family.name;if(seen.has(key))return[];seen.add(key);const preferred=choices.find(c=>c.connection.id===choice.connection.id&&hfsyImageFamily(c.connection.baseUrl,c.model.id)===family&&c.connection.id+'::'+c.model.id===preferredKey);return[{...(preferred??choice),model:{...(preferred??choice).model,name:family.name}}]})}
export function groupHfsyImageOptions<T extends {key:string;name:string;imageParameters?:{baseUrl:string;modelId:string}}>(options:readonly T[],preferredKey?:string):T[]{const wrapped=options.map(original=>({original,connection:{id:original.key.split('::')[0],baseUrl:original.imageParameters?.baseUrl??''},model:{id:original.imageParameters?.modelId??original.key.split('::')[1],name:original.name,enabled:true,capability:'image' as const}}));return groupHfsyImageChoices(wrapped,preferredKey).map(c=>({...c.original,name:c.model.name}))}

/** Explicit HFSY utility defaults requested by the user; server authorizes each call. */
export function hfsyToolModels(baseUrl:string,models:ApiModelConfig[]):ApiModelConfig[]{if(!isHfsyVideoBase(baseUrl))return models;return [...models,...([{id:'seed-audio-1.5',capability:'audio'},{id:'seed-tts-3',capability:'audio'},{id:'video-upscale',capability:'video'}] as const).filter(item=>!models.some(m=>m.id===item.id)).map(item=>({...item,name:item.id,enabled:true,metadata:hfsyCatalogMetadata(item.id)}))]}

export function hfsyImageSummary<T extends VideoChoice>(choices:readonly T[],selected:T){const family=hfsyImageFamily(selected.connection.baseUrl,selected.model.id);if(!family)return undefined;const rows=choices.filter(c=>c.connection.id===selected.connection.id&&c.model.enabled&&hfsyImageFamily(c.connection.baseUrl,c.model.id)===family);const prices=rows.map(c=>(c.model.metadata?.price??hfsyCatalogMetadata(c.model.id)?.price)?.amount).filter((p):p is number=>p!==undefined);const counts=rows.map(c=>(c.model.metadata?.limits??hfsyCatalogMetadata(c.model.id)?.limits)?.images).filter((p):p is number=>p!==undefined);return [hfsyImageResolutions(choices,selected)?.join(' / '),counts.length?Math.min(...counts)+' 张参考图':undefined,prices.length?'¥'+Math.min(...prices).toFixed(2)+(new Set(prices).size>1?' 起/张':'/张'):undefined].filter(Boolean).join(' · ')}
