import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Search, Settings2 } from 'lucide-react'
import { hfsyModelBrand } from './hfsyVideoFamilies'
import { textModelFamily } from './textModelPolicy'
import { useAnchoredPopover } from './useAnchoredPopover'
import type { ApiConnection, ApiModelConfig } from './store'

type Choice = { connection: ApiConnection; model: ApiModelConfig }
type Props = { choices: Choice[]; selectedKey: string; open: boolean; onOpenChange: (open: boolean) => void; onSelect: (key: string) => void; onConfigure: () => void; badge: (name: string) => ReactNode; formatName: (name: string) => string }
const familyNames: Record<string, string> = { gpt: 'OpenAI', claude: 'Anthropic', gemini: 'Google', deepseek: 'DeepSeek', other: '其他模型' }

export function PromptOptimizeModelPicker({ choices, selectedKey, open, onOpenChange, onSelect, onConfigure, badge, formatName }: Props) {
  const [query, setQuery] = useState('')
  const anchorRef = useRef<HTMLButtonElement>(null), panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) setQuery('') }, [open])
  useAnchoredPopover(open, panelRef, () => onOpenChange(false), anchorRef)
  const selected = choices.find(choice => `${choice.connection.id}::${choice.model.id}` === selectedKey)
  const multipleConnections = new Set(choices.map(choice => choice.connection.id)).size > 1
  const groups = useMemo(() => {
    const result = new Map<string, Choice[]>(), search = query.trim().toLowerCase()
    for (const choice of choices) {
      const brand = hfsyModelBrand(choice.connection.baseUrl, choice.model.id) ?? familyNames[textModelFamily(choice.model)]
      if (search && !`${brand} ${choice.model.name} ${choice.model.id} ${choice.connection.name}`.toLowerCase().includes(search)) continue
      const group = result.get(brand)
      if (group) group.push(choice)
      else result.set(brand, [choice])
    }
    return [...result]
  }, [choices, query])
  return <span className="prompt-optimize-picker">
    <button ref={anchorRef} type="button" className={`prompt-optimize-model-trigger ${open ? 'is-open' : ''}`} title={selected ? `优化模型：${formatName(selected.model.name)}` : '选择优化文本模型'} aria-label="选择优化文本模型" aria-expanded={open} onClick={() => onOpenChange(!open)}><ChevronDown size={12}/></button>
    {open && <div ref={panelRef} popover="manual" data-align="start" data-width="310" data-max-height="420" role="dialog" aria-label="优化文本模型" className="prompt-optimize-model-menu anchored-popover">
      <header><span>优化文本模型</span><small>{choices.length} 个可用</small></header>
      <label className="prompt-model-search"><Search size={14}/><input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索模型或品牌" aria-label="搜索优化模型" onKeyDown={event => { if (event.key === 'Escape') onOpenChange(false); event.stopPropagation() }}/></label>
      <div className="prompt-model-results">{groups.map(([brand, items]) => <details className="prompt-model-group" key={brand} open={Boolean(query.trim()) || items.some(choice => `${choice.connection.id}::${choice.model.id}` === selectedKey)}>
        <summary><span>{brand}</span><small>{items.length}</small><ChevronDown size={12}/></summary>
        {items.map(({ connection, model }) => {
          const key = `${connection.id}::${model.id}`, selected = key === selectedKey
          return <button type="button" className={`prompt-model-option ${selected ? 'is-selected' : ''}`} key={key} aria-pressed={selected} onClick={() => { onSelect(key); onOpenChange(false) }}>
            {badge(formatName(model.name))}<span><strong>{formatName(model.name)}</strong>{multipleConnections && <small>{connection.name}</small>}</span>{selected && <Check size={13}/>}
          </button>
        })}
      </details>)}{choices.length > 0 && !groups.length && <p>没有匹配的模型。</p>}</div>
      {!choices.length && <button type="button" className="is-empty" onClick={onConfigure}><Settings2 size={13}/><span>配置文本模型</span></button>}
    </div>}
  </span>
}
