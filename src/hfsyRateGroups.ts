import { HFSY_VIDEO_FAMILIES, groupVideoModelChoices, hfsyImageFamily, hfsyModelBrand, hfsyVideoVariant } from './hfsyVideoFamilies'
import type { ApiModelConfig, ModelCapability } from './store'

export type HfsyRateRow = { id: string; label: string }
export type HfsyRateCard = { key: string; title: string; subtitle: string; rows: HfsyRateRow[] }
export type HfsyRateGroup = { brand: string; cards: HfsyRateCard[] }

const videoVariantOrder = new Map(HFSY_VIDEO_FAMILIES.map(family => [
  `family:${family.id}`, new Map(family.variants.map((variant, index) => [variant.id, index])),
]))

/** Keep the success-rate list aligned with models the canvas actually offers. */
export function frontRateModels(models: ApiModelConfig[], baseUrl: string, kind: ModelCapability): ApiModelConfig[] {
  const active = models.filter(model => model.enabled && model.capability === kind)
  if (kind !== 'video') return active
  const choices = groupVideoModelChoices(active.filter(model => model.id !== 'video-upscale').map(model => ({ connection: { id: 'account', baseUrl }, model })))
  const shown = new Set(choices.flatMap(choice => (choice.familyChoices ?? [choice]).map(item => item.model.id)))
  return active.filter(model => shown.has(model.id) || model.id === 'video-upscale')
}

type VideoDisplay = { key: string; title: string; brand: string; label: string }
function videoDisplay(id: string): VideoDisplay | undefined {
  if (id === 'video-upscale') return { key: 'tool:video-upscale', title: '视频超分', brand: '视频工具', label: '视频超分' }
  const known = hfsyVideoVariant(id)
  if (known) {
    const { family, variant } = known
    return { key: `family:${family.id}`, title: family.name, brand: family.brand, label: [variant.resolution.toUpperCase(), variant.scope === 'images-audio' ? '不支持视频参考' : variant.scope === 'with-video' ? '支持视频参考' : '', variant.billing === 'request' ? '按次' : ''].filter(Boolean).join(' · ') }
  }
  const happywanFixed = /^happywan-(480|720|1080)-fixed-nv$/i.exec(id)
  if (happywanFixed) return { key: 'family:happywan', title: 'HappyWan', brand: 'HappyWan', label: `${happywanFixed[1]}P · 不支持视频参考 · 按次` }
  const mini = /^sd-2-mini-(480|720)$/i.exec(id)
  if (mini) return { key: 'family:seedance-2-mini', title: 'SeeDance 2 Mini', brand: 'SeeDance', label: `${mini[1]}P` }
  if (id === 'sd-2.5-480-draft') return { key: 'family:seedance-2.5-draft', title: 'SeeDance 2.5 草稿与正片', brand: 'SeeDance', label: '480P · 草稿' }
  if (id === 'sd-2.5-1080-final') return { key: 'family:seedance-2.5-draft', title: 'SeeDance 2.5 草稿与正片', brand: 'SeeDance', label: '1080P · 正片' }
  const sd25 = /^sd-2\.5-(480|720|1080|4k)(-nv|-v2)?$/i.exec(id)
  if (sd25) return { key: 'family:seedance-2.5', title: 'SeeDance 2.5', brand: 'SeeDance', label: [sd25[1].toUpperCase().replace(/^(\d+)$/, '$1P'), sd25[2] === '-nv' ? '不支持视频参考' : sd25[2] === '-v2' ? 'V2' : ''].filter(Boolean).join(' · ') }
  if (/^sd-/i.test(id)) return { key: `id:${id}`, title: `SeeDance ${id.slice(3).replaceAll('-', ' ')}`, brand: 'SeeDance', label: id }
  return undefined
}

function readableName(model: ApiModelConfig) {
  if (model.name.trim() && model.name.trim().toLowerCase() !== model.id.trim().toLowerCase()) return model.name.trim()
  return model.id.replace(/[-_]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())
    .replace(/\bGpt\b/g, 'GPT').replace(/\bGlm\b/g, 'GLM').replace(/\bQwen\b/g, 'Qwen')
    .replace(/\bDeepseek\b/g, 'DeepSeek').replace(/\bGemini\b/g, 'Gemini')
    .replace(/\bClaude\b/g, 'Claude').replace(/\bSeedream\b/g, 'Seedream')
}

export function buildHfsyRateGroups(models: ApiModelConfig[], baseUrl: string, search = ''): HfsyRateGroup[] {
  const cards = new Map<string, { brand: string; card: HfsyRateCard }>()
  const seen = new Set<string>()
  const query = search.toLowerCase()
  for (const model of models) {
    if (!model.enabled || seen.has(model.id)) continue
    seen.add(model.id)
    const video = model.capability === 'video' ? videoDisplay(model.id) : undefined
    const imageFamily = model.capability === 'image' ? hfsyImageFamily(baseUrl, model.id) : undefined
    const brand = video?.brand ?? hfsyModelBrand(baseUrl, model.id) ?? '其他模型'
    const key = video?.key ?? (imageFamily ? `image:${imageFamily.name}` : `id:${model.id}`)
    let entry = cards.get(key)
    if (!entry) {
      entry = { brand, card: { key, title: video?.title ?? imageFamily?.name ?? readableName(model), subtitle: '', rows: [] } }
      cards.set(key, entry)
    }
    entry.card.rows.push({ id: model.id, label: video?.label ?? imageFamily?.variants.find(item => item.id === model.id)?.resolutions.join(' / ') ?? model.id })
  }
  const ordered = [...cards.values()].map(({ brand, card }) => {
    const order = videoVariantOrder.get(card.key)
    if (order) {
      card.rows.sort((a, b) => (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1))
      card.subtitle = [...new Set(card.rows.map(row => row.label.split(' · ')[0]))].join(' / ')
    }
    if (card.key.startsWith('image:')) card.subtitle = [...new Set(card.rows.map(row => row.label))].join(' · ')
    return { brand, card }
  }).filter(({ card }) => !query || `${card.title} ${card.subtitle} ${card.rows.map(row => `${row.id} ${row.label}`).join(' ')}`.toLowerCase().includes(query))
  const groups = new Map<string, HfsyRateCard[]>()
  for (const { brand, card } of ordered) {
    const group = groups.get(brand)
    if (group) group.push(card)
    else groups.set(brand, [card])
  }
  const brandOrder = ['SeeDance', 'Kling', 'HappyWan', 'Wan', 'Google', 'OpenAI', 'Anthropic · Claude', '字节跳动', '视频工具', '其他模型']
  return [...groups].sort(([a], [b]) => {
    const ai = brandOrder.indexOf(a), bi = brandOrder.indexOf(b)
    return (ai < 0 ? 100 : ai) - (bi < 0 ? 100 : bi) || a.localeCompare(b, 'zh-CN')
  }).map(([brand, list]) => ({ brand, cards: list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN', { numeric: true })) }))
}

