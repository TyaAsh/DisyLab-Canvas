import { Film, ImagePlus, MessageCircle, Plus } from 'lucide-react'
import { AgentSelect, getModelBrand } from './skill-ui/AgentSelect'

export type WelcomeModelChoice = {
  key: string
  name: string
  connectionName?: string
  groupLabel?: string
  description?: string
}

/** The empty-canvas composer uses the same picker as nodes and Agent. */
export function WelcomeModelSelect({ value, placeholder, options, image, video, typeSelect, onChange }: {
  value: string
  placeholder: string
  options: WelcomeModelChoice[]
  image?: boolean
  video?: boolean
  typeSelect?: boolean
  onChange: (key: string) => void
}) {
  const label = typeSelect ? '生成类型' : image ? '图像模型' : video ? '视频模型' : '文本模型'
  return <AgentSelect
    className="welcome-unified-model-select"
    variant="floating"
    appearance="composer"
    minMenuWidth={392}
    ariaLabel={label}
    value={value}
    placeholder={placeholder}
    options={options.map(model => ({
      value: model.key,
      label: model.name,
      detail: model.description,
      groupLabel: model.groupLabel ?? (!typeSelect && model.key !== '__choose_type__' ? model.connectionName : undefined),
      brand: typeSelect || model.key === '__choose_type__' ? undefined : getModelBrand(model.name),
    }))}
    icon={typeSelect ? <Plus size={14}/> : image ? <ImagePlus size={14}/> : video ? <Film size={14}/> : <MessageCircle size={14}/>}
    onChange={onChange}
  />
}
