import { useEffect, useId, useRef, useState } from 'react'
import { Info, X } from 'lucide-react'
import { getImageModelCapabilities, hfsyVideoLimits, resolveProviderLabel, videoReferenceRules } from './imageApi'
import { useAnchoredPopover } from './useAnchoredPopover'
import { hfsyCatalogMetadata } from './modelCatalog'
import type { ApiModelConfig } from './store'

type Model = Pick<ApiModelConfig, 'id' | 'name' | 'capability' | 'metadata'>

export function modelIntroduction(model: Model) {
  if (model.id.toLowerCase() === 'sd-2.5-1080-final') return '将已完成且未过期的 480p 样片转为 1080p 正片；沿用样片的提示词、比例、素材与时长，每次正片单独计费。'
  if (model.metadata?.description) return model.metadata.description.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
  const id = model.id.toLowerCase()
  if (/seed-audio/.test(id)) return '根据描述生成配音、音乐或音效，也可以参考图片、视频或音频。参考图片单独使用，视频可以搭配音频。'
  if (model.capability==='audio') return '声音生成与文字配音；支持的声音用途、音色和参考素材以当前连接与模型为准。'
  if (/seedream/.test(id)) return '多模态图像创作，支持文字生成与参考图编辑。'
  if (/nano-banana/.test(id)) return '图像生成与参考图编辑，可用于风格探索和视觉迭代。'
  if (/gpt-image/.test(id)) return '图像生成与编辑，可用规格及透明输出以当前型号为准。'
  if (/^sd-2\.5-flash/.test(id)) return 'Flash 视频创作，支持多模态参考、首尾帧与视频编辑。'
  if (/^sd-/.test(id)) return 'SD 视频创作；不同型号的时长、清晰度与参考素材限制不同。'
  if (/^wan/.test(id)) return 'Wan 视频创作，可用生成方式与参考素材以当前连接为准。'
  if (/minimax-h3/.test(id)) return '图片驱动视频创作；HFSY 接口至少需要一张图片，可搭配参考音频。'
  if (/claude/.test(id)) return /opus/.test(id) ? 'Claude Opus 系列，适合复杂分析、长文与代码任务。' : /haiku/.test(id) ? 'Claude Haiku 系列，适合轻量对话与快速处理。' : /sonnet/.test(id) ? 'Claude Sonnet 系列，适合日常写作、分析与代码协作。' : 'Claude 对话模型，可用于写作、分析与代码协作。'
  if (/deepseek/.test(id)) return 'DeepSeek 对话模型，可用于中文写作、分析与代码任务。'
  if (/^gpt/.test(id)) return 'GPT 对话模型，可用于日常问答、写作、分析与代码协作。'
  return '厂商暂未提供该型号的详细介绍；支持范围以当前接口为准。'
}

export function modelPriceLabel(model: Model) {
  const price = model.metadata?.price
  if(model.id==='seed-tts-3'&&price)return `¥${price.amount} / 千字符 · 向上取整`
  return price ? `¥${price.amount.toLocaleString('zh-CN', { maximumFractionDigits:6 })} / ${price.unit === 'second' ? '秒' : model.capability==='video'?'条':'次'}` : ''
}

function modelCapabilityFacts(baseUrl: string, model: Model) {
  if (resolveProviderLabel(baseUrl) === 'HFSY' && model.id.toLowerCase() === 'sd-2.5-1080-final') return '480p 样片转正片 · 1080p · 时长跟随样片'
  const image = model.capability === 'image' ? getImageModelCapabilities(baseUrl, model.id) : undefined
  if (image) return [image.resolutions.join(' / '), 'images' in image ? `最多 ${image.images} 张参考图` : undefined, image.outputs.includes('transparent-png') ? '透明背景' : undefined].filter(Boolean).join(' · ')
  const video = model.capability === 'video' && resolveProviderLabel(baseUrl) === 'HFSY' ? hfsyVideoLimits(model.id) : undefined
  if (video) return [/(?:^|-)(480|720|1080|4k)(?:-|$)/i.exec(model.id)?.[1].toUpperCase().replace(/^(\d+)$/, '$1P'), `${video.minSeconds}–${video.maxSeconds} 秒`, `${video.images} 图${video.videos ? ` / ${video.videos} 视频` : ''}${video.audios ? ` / ${video.audios} 音频` : ''}`].filter(Boolean).join(' · ')
  if (model.capability === 'text') return /opus|astra|reasoner|pro/i.test(model.id) ? '复杂分析 · 长文 · 代码' : /haiku|flash|mini|luna/i.test(model.id) ? '轻量对话 · 快速处理' : '对话 · 写作 · 代码'
  if(model.capability==='audio')return /seed-audio/.test(model.id)?'配音 · 音乐 · 音效':'文字配音 · 查看音色说明'
  return model.capability === 'image' ? '图像创作' : model.capability === 'video' ? '视频创作' : '查看厂商介绍'
}

export function modelKeyFacts(baseUrl: string, model: Model) {
  if(resolveProviderLabel(baseUrl)==='HFSY'&&model.id==='seed-tts-3')return '文字配音 · 143 种音色 · ¥0.04 起/千字符'
  const facts = modelCapabilityFacts(baseUrl, model)
  if (model.capability !== 'image' && model.capability !== 'video') return facts
  const metadata = model.metadata?.price ? model.metadata : resolveProviderLabel(baseUrl) === 'HFSY' ? hfsyCatalogMetadata(model.id) : model.metadata
  const price = modelPriceLabel({ ...model, metadata })
  return [facts, price].filter(Boolean).join(' · ')
}

export function ModelInformation({ model, baseUrl }: { model: Model; baseUrl: string }) {
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null), anchorRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  useAnchoredPopover(open, panelRef, () => setOpen(false), anchorRef)
  useEffect(() => { if (open) panelRef.current?.focus({ preventScroll:true }) }, [open])
  const image = model.capability === 'image' ? getImageModelCapabilities(baseUrl, model.id) : undefined
  const video = model.capability === 'video' && resolveProviderLabel(baseUrl) === 'HFSY' ? hfsyVideoLimits(model.id) : undefined
  const rules = model.capability === 'video' ? videoReferenceRules(baseUrl, model.id) : undefined
  const metadata = model.metadata??(resolveProviderLabel(baseUrl)==='HFSY'?hfsyCatalogMetadata(model.id):undefined)
  const priceLabel = modelPriceLabel({...model,metadata})
  const resolution = /(?:^|-)(480|720|1080|4k)(?:-|$)/i.exec(model.id)?.[1].toUpperCase()
  const facts: Array<[string, string | undefined]> = resolveProviderLabel(baseUrl) === 'HFSY' && model.id.toLowerCase() === 'sd-2.5-1080-final' ? [
    ['来源', '已完成且未过期的 sd-2.5-480-draft 样片'], ['清晰度', '1080p'], ['时长与比例', '跟随样片，不能另行修改'],
  ] : [
    ['清晰度', image?.resolutions.join(' / ') || (resolution && model.capability === 'video' ? `${resolution}${resolution === '4K' ? '' : 'P'}` : metadata?.limits?.resolutions?.join(' / '))],
    ['时长', video ? `${video.minSeconds}–${video.maxSeconds} 秒${video.durations ? `（${video.durations.join(' / ')}）` : ''}` : undefined],
    ['比例', (image?.ratios ?? video?.ratios ?? metadata?.limits?.ratios)?.join(' · ')],
    ['参考图片', image && 'images' in image ? `最多 ${image.images} 张` : video ? `${video.minImages ? `至少 ${video.minImages} 张，` : ''}最多 ${video.images} 张` : undefined],
    ['参考视频', video ? video.videos ? `最多 ${video.videos} 段` : '不支持' : undefined],
    ['参考音频', video ? video.audios ? `最多 ${video.audios} 段` : '不支持' : undefined],
    ['首尾帧', rules ? rules.frames ? '支持，需按对应模式添加素材' : '当前接口未提供' : undefined],
    ['提示词', video?.prompt || metadata?.limits?.prompt ? `最多 ${video?.prompt ?? metadata?.limits?.prompt} 字符` : undefined],
    ['输出', image?.outputs.join(' / ')],
  ]
  if(model.capability==='audio'&&/seed-audio/.test(model.id))facts.push(['图片参考','最多 1 张 · 单独使用\n每张 ≤ 10 MB'],['视频参考','最多 1 段 · MP4 / MOV\n4–360 秒 · 每段 ≤ 200 MB'],['音频参考','最多 6 段 · MP3 / WAV\n每段 2–30 秒 · 每段 ≤ 15 MB'])
  if(model.id==='seed-tts-3')facts.push(['音色','143 种文档音色，或填写账号可用的音色 ID'],['输入','仅朗读原文与音色 ID，不接收参考素材'],['计费','每千字符向上取整；标点、空格、换行均计入，账号最低计费量另计'])
  return <div className="model-information-control" onClick={event => event.stopPropagation()}>
    <button ref={anchorRef} type="button" className="model-information-trigger" aria-label={`查看 ${model.name} 的模型说明`} title="查看规格与说明" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}><Info size={14} aria-hidden="true" /></button>
    {open && <div id={panelId} ref={panelRef} popover="manual" role="dialog" tabIndex={-1} aria-label={`${model.name} 模型说明`} className="anchored-popover model-information-panel" data-width="340" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); anchorRef.current?.focus() } }}>
    <header><strong>{model.name}</strong><button type="button" aria-label="关闭模型说明" onClick={() => { setOpen(false); anchorRef.current?.focus() }}><X size={14}/></button></header>
    <div className="model-information-body"><p>{modelIntroduction({...model,metadata})}</p>
      <dl>{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {priceLabel && <p className="model-information-price">{priceLabel}</p>}
      {metadata?.price && <p className="model-information-note">官网公开标价，实际扣费以账号分组和厂商账单为准。</p>}
      {!metadata?.price && metadata?.sourceUrl?.includes('/docs/api') && <p className="model-information-note">官方文档已提供接口，公开价格暂未提供。实际费用以账号分组和厂商账单为准。</p>}
      {metadata?.sourceUrl && <a href={metadata.sourceUrl} target="_blank" rel="noreferrer">{metadata.price ? '查看厂商说明与价格 ↗' : '查看厂商说明'}</a>}
    </div></div>}
  </div>
}
