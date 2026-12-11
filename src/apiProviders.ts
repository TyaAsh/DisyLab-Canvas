export type ApiProviderPreset = {
  id: string
  name: string
  badge: string
  detail: string
  baseUrl: string
  consoleUrl?: string
  docsUrl?: string
  featured?: boolean
  accountOnly?: boolean
}

export const API_PROVIDER_PRESETS: readonly ApiProviderPreset[] = [
  { id: 'hfsy', name: 'HFSY API', badge: 'HF', baseUrl: 'https://www.hfsyapi.cn/v1', detail: '文本 · 图像 · 视频', consoleUrl: 'https://www.hfsyapi.cn/', docsUrl: 'https://www.hfsyapi.cn/docs/api', featured: true },
  { id: 'grsai', name: 'GRS AI', badge: 'GR', baseUrl: 'https://grsai.dakka.com.cn/v1', detail: '文本 · 图像 · 视频', docsUrl: 'https://grsai.com/documents/chat', consoleUrl: 'https://grsai.com/' },
  { id: 'relayon', name: '万象 API', badge: 'RA', baseUrl: 'https://relayonapi.com/v1', detail: 'RelayOnAPI · 多模型聚合', consoleUrl: 'https://relayonapi.com/', docsUrl: 'https://relayonapi.com/docs' },
  { id: 'minimax', name: 'MiniMax 官方', badge: 'MM', baseUrl: 'https://api.minimaxi.com/v1', detail: '文本 · 海螺视频 · 语音', consoleUrl: 'https://platform.minimaxi.com/', docsUrl: 'https://platform.minimax.io/docs/api-reference/video-generation-v2-create' },
  { id: 'xai', name: 'xAI / Grok 官方', badge: 'xAI', baseUrl: 'https://api.x.ai/v1', detail: '文本 · 图像 · 视频', consoleUrl: 'https://console.x.ai/', docsUrl: 'https://docs.x.ai/' },
  { id: 'ark', name: '火山方舟', badge: '方舟', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', detail: '豆包 · Seedream · Seedance', consoleUrl: 'https://console.volcengine.com/ark/region:cn-beijing/overview', docsUrl: 'https://docs.volcengine.com/docs/ark/model-list?lang=zh' },
  { id: 'jimeng', name: '即梦', badge: '即梦', baseUrl: 'https://jimeng.jianying.com/cli', detail: '官方账号授权 · 桌面版', consoleUrl: 'https://jimeng.jianying.com/', docsUrl: 'https://bytedance.larkoffice.com/wiki/FVTwwm0bGiishxkKOoScdHR2nsg', accountOnly: true },
  { id: 'apimart', name: 'APIMart', badge: 'AP', baseUrl: 'https://api.apimart.ai/v1', detail: 'OpenAI 兼容 · 余额查询', docsUrl: 'https://docs.apimart.ai/', consoleUrl: 'https://apimart.ai/' },
  { id: 'openai', name: 'OpenAI', badge: 'OA', baseUrl: 'https://api.openai.com/v1', detail: 'GPT · 图像模型', docsUrl: 'https://developers.openai.com/api/docs/', consoleUrl: 'https://platform.openai.com/' },
  { id: 'gemini', name: 'Google Gemini', badge: 'G', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', detail: '官方 Gemini · OpenAI 兼容', docsUrl: 'https://ai.google.dev/gemini-api/docs', consoleUrl: 'https://aistudio.google.com/' },
  { id: 'runninghub', name: 'RunningHub', badge: 'RH', baseUrl: 'https://www.runninghub.ai/openapi/v1', detail: '工作流 · 媒体生成', docsUrl: 'https://www.runninghub.cn/runninghub-api-doc-cn/', consoleUrl: 'https://www.runninghub.ai/' },
  { id: 'custom', name: '自定义接口', badge: 'API', baseUrl: '', detail: '填写 OpenAI 兼容地址' },
]

/** Providers offered by the connection picker. The registry also resolves saved connections. */
export const API_PROVIDER_CHOICES = API_PROVIDER_PRESETS.filter(({ id }) => id !== 'xai' && id !== 'apimart')

export function apiProviderForBase(baseUrl: string) {
  let host: string
  try { host = new URL(baseUrl.trim()).hostname } catch { return undefined }
  const aliases: Record<string, string> = {
    'grsaiapi.com': 'grsai', 'www.grsaiapi.com': 'grsai',
    'api.hfsyapi.cn': 'hfsy', 'apigo.hfsyapi.cn': 'hfsy',
    'api.minimax.io': 'minimax', 'api.relayonapi.com': 'relayon', 'www.relayonapi.com': 'relayon',
  }
  return API_PROVIDER_PRESETS.find((preset) => preset.baseUrl && (preset.id === aliases[host] || new URL(preset.baseUrl).hostname === host))
}

export function customApiConsoleUrl(baseUrl: string) {
  try {
    const url = new URL(baseUrl)
    return url.protocol === 'https:' && !url.username && !url.password ? url.origin : undefined
  } catch { return undefined }
}
