import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Check, ChevronDown, MessageCircle } from 'lucide-react'

type ModelBrand = 'openai' | 'gemini' | 'claude' | 'doubao' | 'jimeng' | 'kimi' | 'grok' | 'deepseek' | 'qwen' | 'glm' | 'minimax' | 'google' | 'generic'
export type SelectOption = { value: string; label: string; detail?: string; brand?: ModelBrand; icon?: ReactNode }
type SelectGroup = { label: string; options: SelectOption[] }

const brandMeta: Record<ModelBrand, { label: string; glyph: string; color: string; background: string }> = {
  openai: { label: 'OpenAI', glyph: '◎', color: '#e8f3ef', background: 'rgba(90, 145, 128, .2)' },
  gemini: { label: 'Gemini', glyph: '✦', color: '#9fc5ff', background: 'rgba(68, 119, 216, .2)' },
  claude: { label: 'Claude', glyph: 'C', color: '#e8b994', background: 'rgba(181, 102, 55, .2)' },
  doubao: { label: '豆包', glyph: '豆', color: '#a9b8ff', background: 'rgba(92, 104, 224, .2)' },
  jimeng: { label: '即梦', glyph: '即', color: '#f1a8dc', background: 'rgba(203, 72, 161, .2)' },
  google: { label: 'Google', glyph: 'G', color: '#9fcbff', background: 'rgba(65, 133, 221, .2)' },
  kimi: { label: 'Kimi', glyph: 'K', color: '#b9b6ff', background: 'rgba(116, 103, 224, .2)' },
  grok: { label: 'Grok', glyph: 'xAI', color: '#e4e9ed', background: 'rgba(155, 165, 174, .18)' },
  deepseek: { label: 'DeepSeek', glyph: 'D', color: '#8ac8ff', background: 'rgba(57, 133, 214, .2)' },
  qwen: { label: '通义', glyph: 'Q', color: '#8ed9c2', background: 'rgba(53, 165, 130, .2)' },
  glm: { label: '智谱', glyph: 'GLM', color: '#d0b5ff', background: 'rgba(130, 91, 210, .2)' },
  minimax: { label: 'MiniMax', glyph: 'M', color: '#ffb69b', background: 'rgba(218, 103, 67, .2)' },
  generic: { label: 'AI 模型', glyph: 'AI', color: '#b8c1cb', background: 'rgba(126, 139, 153, .16)' },
}

export function getModelBrand(name: string): ModelBrand {
  const normalized = name.toLowerCase().replace(/[\s_-]+/g, '')
  if (/gpt|openai|dall|sora/.test(normalized)) return 'openai'
  if (/gemini/.test(normalized)) return 'gemini'
  if (/claude|anthropic/.test(normalized)) return 'claude'
  if (/即梦|jimeng|dreamina|seedream|seedance/.test(normalized)) return 'jimeng'
  if (/豆包|doubao/.test(normalized)) return 'doubao'
  if (/kimi|moonshot/.test(normalized)) return 'kimi'
  if (/grok|xai/.test(normalized)) return 'grok'
  if (/deepseek/.test(normalized)) return 'deepseek'
  if (/qwen|通义|tongyi|千问/.test(normalized)) return 'qwen'
  if (/glm|智谱|chatglm|zhipu/.test(normalized)) return 'glm'
  if (/minimax|hailuo|海螺/.test(normalized)) return 'minimax'
  if (/nanobanana|imagen|google/.test(normalized)) return 'google'
  return 'generic'
}

const brandMarkStyle: CSSProperties = {
  width: 20,
  height: 20,
  flex: '0 0 20px',
  borderRadius: 7,
  display: 'inline-grid',
  placeItems: 'center',
  fontSize: 8,
  fontWeight: 800,
  lineHeight: 1,
  letterSpacing: '-.02em',
}

function ModelBrandMark({ brand }: { brand: ModelBrand }) {
  const meta = brandMeta[brand]
  return (
    <span
      className="agent-model-brand"
      aria-hidden="true"
      title={meta.label}
      style={{ ...brandMarkStyle, '--model-brand-color': meta.color, color: meta.color, background: meta.background } as CSSProperties}
    >
      {meta.glyph}
    </span>
  )
}

export function AgentSelect({ ariaLabel, value, placeholder, options, groups = [], icon, onChange, className = '', variant = 'default', disabled = false, minMenuWidth = 0, appearance = 'default', menuAlign = 'start' }: {
  ariaLabel: string
  value: string
  placeholder: string
  options: SelectOption[]
  groups?: SelectGroup[]
  icon: ReactNode
  onChange: (value: string) => void
  className?: string
  variant?: 'default' | 'conversation' | 'floating'
  disabled?: boolean
  minMenuWidth?: number
  appearance?: 'default' | 'composer'
  menuAlign?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const availableOptions = [...options, ...groups.flatMap((group) => group.options)]
  const selected = availableOptions.find((option) => option.value === value)

  useLayoutEffect(() => {
    if (!open || disabled || variant !== 'floating') return
    const menu = menuRef.current
    const trigger = triggerRef.current
    if (!menu || !trigger) return
    const rect = trigger.getBoundingClientRect()
    const panel = appearance === 'composer' ? trigger.closest('.agent-panel')?.getBoundingClientRect() : undefined
    const leftEdge = Math.max(12, (panel?.left ?? 0) + 12)
    const rightEdge = Math.min(window.innerWidth - 12, (panel?.right ?? window.innerWidth) - 12)
    const topEdge = Math.max(12, (panel?.top ?? 0) + 12)
    const bottomEdge = Math.min(window.innerHeight - 12, (panel?.bottom ?? window.innerHeight) - 12)
    const below = bottomEdge - rect.bottom - 8
    const above = rect.top - topEdge - 8
    const upward = below < 210 && above > below
    menu.dataset.direction = upward ? 'up' : 'down'
    const width = Math.max(0, Math.min(Math.max(rect.width, minMenuWidth), rightEdge - leftEdge))
    const preferredLeft = menuAlign === 'end' ? rect.right - width : rect.left
    menu.style.left = `${Math.max(leftEdge, Math.min(preferredLeft, rightEdge - width))}px`
    menu.style.width = `${width}px`
    menu.style.top = upward ? 'auto' : `${rect.bottom + 8}px`
    menu.style.bottom = upward ? `${window.innerHeight - rect.top + 8}px` : 'auto'
    menu.style.maxHeight = `${Math.max(0, Math.min(appearance === 'composer' ? 328 : 260, upward ? above : below))}px`
    menu.showPopover()
    const close = () => setOpen(false)
    const pane = trigger.closest('.agent-project-pane, .agent-panel-messages, .agent-reference-purposes')
    pane?.addEventListener('scroll', close)
    window.addEventListener('resize', close)
    return () => {
      pane?.removeEventListener('scroll', close)
      window.removeEventListener('resize', close)
      if (menu.matches(':popover-open')) menu.hidePopover()
    }
  }, [open, disabled, variant, minMenuWidth, appearance, menuAlign])

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  useEffect(() => {
    if (!open) return
    const menu = menuRef.current
    const initialOption = menu?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]')
      ?? menu?.querySelector<HTMLButtonElement>('[role="option"]')
    window.requestAnimationFrame(() => initialOption?.focus())
  }, [open, value])

  const moveOptionFocus = (direction: 1 | -1) => {
    const optionButtons = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])]
    if (!optionButtons.length) return
    const currentIndex = optionButtons.indexOf(document.activeElement as HTMLButtonElement)
    optionButtons[(currentIndex + direction + optionButtons.length) % optionButtons.length]?.focus()
  }

  const selectedBrand = selected?.brand
  const renderOption = (option: SelectOption) => (
    <button
      type="button"
      role="option"
      aria-selected={option.value === value}
      className={option.value === value ? 'is-selected' : ''}
      key={option.value}
      onClick={() => {
        onChange(option.value)
        setOpen(false)
        window.requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('.agent-select-trigger')?.focus())
      }}
    >
      <span className="agent-select-option-main" title={option.label}>
        {option.brand && <ModelBrandMark brand={option.brand} />}
        {!option.brand && option.icon && <span className="agent-select-option-icon" aria-hidden="true">{option.icon}</span>}
        {variant === 'conversation' && <MessageCircle size={15} aria-hidden="true" />}
        <span className="agent-select-option-text"><strong>{option.label}</strong>{option.detail && <small title={option.detail}>{option.detail}</small>}</span>
      </span>
      {option.value === value && <Check size={14} aria-hidden="true" />}
    </button>
  )

  return (
    <div ref={rootRef} className={`agent-custom-select ${className} ${open ? 'is-open' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        className="agent-select-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span className="agent-select-icon" style={{ width: 20, display: 'inline-grid', placeItems: 'center' }}>
          {selectedBrand ? <ModelBrandMark brand={selectedBrand} /> : selected?.icon ?? icon}
        </span>
        <span className={`agent-select-value ${selected ? '' : 'is-placeholder'}`}>{selected?.label ?? placeholder}</span>
        <ChevronDown size={14} className="agent-select-chevron" />
      </button>
        <div
          ref={menuRef}
          id={menuId}
          className={`agent-select-menu is-${variant} ${appearance === 'composer' ? 'is-composer-menu' : ''}`}
          data-expanded={open && !disabled}
          popover={variant === 'floating' ? 'manual' : undefined}
          role="listbox"
          inert={!open || disabled}
          aria-label={`${ariaLabel}选项`}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setOpen(false)
              rootRef.current?.querySelector<HTMLButtonElement>('.agent-select-trigger')?.focus()
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              moveOptionFocus(event.key === 'ArrowDown' ? 1 : -1)
            } else if (event.key === 'Home' || event.key === 'End') {
              event.preventDefault()
              const optionButtons = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')
              optionButtons?.[event.key === 'Home' ? 0 : optionButtons.length - 1]?.focus()
            } else if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) {
              event.preventDefault()
              event.target.click()
            }
          }}
        >
          {appearance === 'composer' && <div className="agent-composer-menu-heading" aria-hidden="true"><span>{ariaLabel}</span><small>{availableOptions.length} 个选项</small></div>}
          <div className={appearance === 'composer' ? 'agent-composer-menu-options' : 'agent-select-options'} role="presentation">
          {variant === 'conversation' && <div className="agent-select-menu-heading" aria-hidden="true">对话记录</div>}
          {options.map(renderOption)}
          {groups.filter((group) => group.options.length).map((group) => (
            <div key={group.label} className="agent-select-menu-group" role="group" aria-label={group.label}>
              <div className="agent-select-menu-heading" aria-hidden="true">{group.label}</div>
              {group.options.map(renderOption)}
            </div>
          ))}
          {!availableOptions.length && <p>暂无可用选项</p>}
          </div>
        </div>
    </div>
  )
}
