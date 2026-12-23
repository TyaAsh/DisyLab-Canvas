import { useState } from 'react'
const logos = [
  { pattern: /muse[-_\s]*video|meta/i, label:'Meta',file:'meta.ico' },
  { pattern: /^mj(?:[\s_-]|$)|midjourney/i, label: 'Midjourney', file: 'midjourney.png' },
  { pattern: /gpt|openai|chatgpt/i, label: 'OpenAI', file: 'openai.svg' },
  { pattern: /claude|anthropic/i, label: 'Anthropic', file: 'anthropic.png' },
  { pattern: /nano.?banana|gemini|imagen|google/i, label: 'Google Gemini', file: 'google-gemini.png' },
  { pattern: /deepseek/i, label: 'DeepSeek', file: 'deepseek.png' },
  { pattern: /qwen|通义千问/i, label: 'Qwen', file: 'qwen.png' },
  { pattern: /grok|xai/i, label: 'xAI', file: 'grok.png' },
  { pattern: /glm|智谱/i, label: '智谱', file: 'glm.svg' },
  { pattern: /kimi|moonshot/i, label: 'Kimi', file: 'kimi.png' },
  { pattern: /seedance|seedream|seed[-\s]?(?:audio|tts)|^sd-2/i, label: 'ByteDance Seed', file: 'bytedance-seed.ico' },
  { pattern: /kling|可灵/i, label: 'Kling AI', file: 'kling-ai.png' },
  { pattern: /happywan/i, label: '阿里云', file: 'alibaba-cloud.png' },
  { pattern: /(?:^|\s)wan(?:\s|[-\d])|通义万相/i, label: 'Wan', file: 'wan.ico' },
  { pattern: /minimax|hailuo|海螺/i, label: 'MiniMax', file: 'minimax.ico' },
]
export function VideoVendorLogo({name}:{name:string}) {
  const [failedSrc,setFailedSrc]=useState<string>()
  const brand = logos.find(brand=>brand.pattern.test(name))
  if(brand && failedSrc===brand.file)return <span className="vendor-logo-fallback" title={brand.label} aria-hidden="true">{brand.label.slice(0,2)}</span>
  return brand ? <img onError={()=>setFailedSrc(brand.file)} className="video-vendor-logo" src={`${import.meta.env.BASE_URL}brands/${brand.file}`} alt="" title={brand.label} width={26} height={26} loading="lazy" decoding="async"/> : null
}
export function hasVideoVendorLogo(name:string) { return logos.some(brand=>brand.pattern.test(name)) }
