import { Check, Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { getColorAppearance, setColorAppearance, subscribeColorAppearance } from '../colorAppearance'
import { getMaterialAppearance, setMaterialAppearance, subscribeMaterialAppearance } from '../materialAppearance'
import { LANGUAGES, setLocale } from './core'
import { OriginalText, useLocale } from './react'

export function LanguageSettings() {
  const locale = useLocale()
  const material = useSyncExternalStore(subscribeMaterialAppearance, getMaterialAppearance)
  const appearance = useSyncExternalStore(subscribeColorAppearance, getColorAppearance)
  return <section className="language-settings-panel" aria-label="语言与显示">
    <fieldset className="appearance-settings"><legend>界面外观</legend><div className="appearance-options">
      {([{ value: 'light', label: '浅色', Icon: Sun }, { value: 'dark', label: '深色', Icon: Moon }] as const).map(({ value, label, Icon }) => <label key={value} className={appearance === value ? 'is-selected' : ''}>
        <input type="radio" name="interface-appearance" value={value} checked={appearance === value} onChange={() => setColorAppearance(value)} /><Icon size={17} aria-hidden="true" /><span>{label}</span>
      </label>)}
    </div></fieldset>
    <div className="settings-preference-columns">
      <fieldset><legend>界面语言</legend><div className="language-options">
        {LANGUAGES.map(language => <label key={language.value} className={locale === language.value ? 'is-selected' : ''}>
          <input type="radio" name="interface-language" value={language.value} checked={locale === language.value} onChange={() => setLocale(language.value)} />
          <span><strong><OriginalText>{language.label}</OriginalText></strong><small>{language.detail}</small></span><Check className="settings-selection-check" size={16} aria-hidden="true" />
        </label>)}
      </div><p className="language-settings-note">语言偏好保存在此设备，创作内容保持原样。</p></fieldset>
      <fieldset><legend>界面材质</legend><div className="language-options">
        {([{ value: 'clear', label: '通透', detail: '轻薄透视，背景模糊' }, { value: 'medium', label: '中等', detail: '适度透视，兼顾清晰与层次' }, { value: 'solid', label: '实色', detail: '不透视背景，关闭模糊' }] as const).map(option => <label key={option.value} className={material === option.value ? 'is-selected' : ''}>
          <input type="radio" name="interface-material" value={option.value} checked={material === option.value} onChange={() => setMaterialAppearance(option.value)} />
          <span><strong>{option.label}</strong><small>{option.detail}</small></span><Check className="settings-selection-check" size={16} aria-hidden="true" />
        </label>)}
      </div>
        <div className="material-preview" aria-label="当前材质预览">
          <div className="material-preview-scene" aria-hidden="true"><i /><b /><span>DisyLab</span></div>
          <div className="material-preview-surface"><strong>{material === 'clear' ? '通透' : material === 'solid' ? '实色' : '中等'}</strong><span>材质预览</span></div>
        </div>
      </fieldset>
    </div>
  </section>
}
