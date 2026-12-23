import { useState } from 'react'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import type { ApiSettings, ApiModelConfig } from './store'
import { fetchRemoteModels } from './imageApi'
import { defaultMediaModelEnabled } from './modelCatalog'
import { manageHfsyVideoModels } from './hfsyVideoFamilies'
import './desktop-models.css'

export async function refreshDesktopModels(settings: ApiSettings): Promise<ApiSettings> {
  const connection = settings.connections.find(c => c.id === 'desktop-hfsy')
  if (!connection) return settings
  const models = await fetchRemoteModels(connection)
  const previous = new Map(connection.models.map(model => [model.id, model]))
  const next: ApiModelConfig[] = models.map(model => ({ ...model, enabled: previous.get(model.id)?.enabled ?? (defaultMediaModelEnabled(model) || model.id === 'kling-4.5-480' || model.id === 'deepseek-v4-pro' || /claude/.test(model.id)), manuallyEnabled: previous.get(model.id)?.manuallyEnabled }))
  return { ...settings, connections: settings.connections.map(c => c.id === connection.id ? { ...connection, models: manageHfsyVideoModels(connection.baseUrl, next), modelsFetchedAt: new Date().toISOString() } : c) }
}

export function DesktopModelPanel({ settings, onChange }: { settings: ApiSettings; onChange: (settings: ApiSettings) => void }) {
  const connection = settings.connections.find(c => c.id === 'desktop-hfsy')
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('')
  const refresh = async () => {
    if (busy) return
    setBusy(true); setNotice('')
    try { onChange(await refreshDesktopModels(settings)); setNotice('已更新账号模型，节点与 Agent 中的选择已同步。') }
    catch (error) { setNotice(error instanceof Error ? error.message : '更新失败') }
    finally { setBusy(false) }
  }
  return <section className="desktop-model-panel" aria-label="HFSY 私人连接">
    <header><div><span className="desktop-model-provider">HFSY · 私人连接</span><h3>模型由系统自动管理</h3><p>直接在节点或 Agent 中按品牌选择模型，在参数中选择清晰度、参考范围和计费方式。</p></div><button type="button" onClick={() => void refresh()} disabled={busy}>{busy ? <LoaderCircle size={14} className="is-spinning"/> : <RefreshCw size={14}/>}更新目录</button></header>
    <div className="desktop-model-list desktop-managed-models">
      <article><h4>图像与视频</h4><p>同系列型号已合并，参数会对应真实接口型号，并显示预估费用。</p></article>
      <article><h4>文本与音频</h4><p>文本按品牌分组。音频默认使用 Seed Audio 1.5，也可选择 Seed TTS 3 配音。</p></article>
    </div>
    <p>视频超分默认使用 video-upscale。密钥由 Windows 系统凭据库保管。</p>
    <p>余额、用量和调用记录可在“余额与用量”中查看。{connection?.modelsFetchedAt ? '模型目录已保存到本机。' : '可更新目录核对当前账号可用型号。'}</p>
    {notice && <p role="status" className="desktop-model-notice">{notice}</p>}
  </section>
}
