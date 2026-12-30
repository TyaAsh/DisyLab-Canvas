import { useEffect, useId, useState, type ReactNode } from 'react'
import { Check, Copy, Download, Plug } from 'lucide-react'
import type { useMcpConnection } from './useMcpConnection'
import { createMcpConnectionMessage } from './mcpPairing'
import { translateUi } from './i18n/core'
import { useLocale } from './i18n/react'
import './mcp-connection.css'

const examples = ['看看当前画布，解释节点之间的关系。', '添加三张产品场景图节点，先写提示词，不生成。', '生成第二个图片节点，完成后把原图取回给我。', '添加一个产品展示视频节点，先写镜头和动作提示词，不生成。', '把这张图片连到视频节点，按已启用模型支持的规格生成，完成后把视频文件取回给我。']
export type McpClient = 'codex' | 'grok-build' | 'workbuddy'
const clients = [
  { id: 'codex', name: 'Codex', logo: '/brands/openai.svg', detail: '编程与画布协作', install: 'npm run mcp:install' },
  { id: 'grok-build', name: 'Grok Build', logo: '/brands/grok-build.svg', detail: '代码与创意工作流', install: 'npm run mcp:install:grok' },
  { id: 'workbuddy', name: 'WorkBuddy', logo: '/brands/workbuddy.svg', detail: '办公与素材创作', install: 'npm run mcp:install:workbuddy' },
] as const
function ClientPicker({ value, onChange }: { value: McpClient; onChange: (value: McpClient) => void }) {
  return <div className="mcp-client-picker" role="group" aria-label="选择 MCP 客户端">{clients.map(client => <button key={client.id} type="button" aria-pressed={value === client.id} className={value === client.id ? 'is-active' : ''} onClick={() => onChange(client.id)}><span className="mcp-client-brand"><img className={`mcp-brand-icon mcp-brand-${client.id}`} src={client.logo} alt=""/><strong>{client.name}</strong></span><small>{client.detail}</small><span className="mcp-client-check" aria-hidden="true">{value === client.id && <Check size={12}/>}</span></button>)}</div>
}

function NativeMcpPanel({ connection, projectName }: { connection: ReturnType<typeof useMcpConnection>; projectName: string }) {
  const native = connection.native!
  const [client, setClient] = useState<McpClient>('codex'), [write, setWrite] = useState(true), [generate, setGenerate] = useState(false)
  const [configuration, setConfiguration] = useState<{ path: string; config: string; backup?: string }>(), [notice, setNotice] = useState(''), [pending, setPending] = useState(false)
  const selected = clients.find(row => row.id === client)!
  useEffect(() => { let active = true; void native.configure(client, false).then(value => { if (active) setConfiguration(value) }).catch(e => { if (active) setNotice(String(e)) }); return () => { active = false } }, [client])
  const install = async () => { setPending(true); setNotice(''); try { const value = await native.configure(client, true); setConfiguration(value); setNotice(`已写入 ${selected.name} 配置，其他连接器已保留。${value.backup ? '原配置已备份。' : ''}请在客户端启用 disylab-desktop 并新建对话。`) } catch (e) { setNotice(String(e)) } finally { setPending(false) } }
  const connectNow = async () => {
    setPending(true); setNotice('')
    try {
      const value = await native.configure(client, true)
      setConfiguration(value)
      const authorized = await connection.connect(write, generate)
      if (!authorized) { setNotice('配置已写入，但项目授权未完成。请查看下方错误后重试。'); return }
      if (client === 'codex') {
        try { await native.launchCodex(); setNotice('项目已授权，已尝试打开 Codex。若出现安装界面，请先完成安装；然后新建对话，发送“连接 DisyLab”。') }
        catch (error) { setNotice(`项目已授权。${error instanceof Error ? error.message : String(error)}`) }
      } else setNotice(`项目已授权。请在 ${selected.name} 启用 disylab-desktop，然后新建对话。`)
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)) }
    finally { setPending(false) }
  }
  return <section className="mcp-settings-panel" aria-label="桌面 MCP 连接">
    <div className="mcp-connection-status" role="status"><span className={connection.status === '已连接' ? 'is-connected' : ''}/><strong>{connection.status}</strong><small>{native.grant?.projectName || `当前项目：${projectName}`}</small>{native.grant && <button type="button" className="image-option-chip" onClick={connection.disconnect}>撤销授权</button>}</div>
    <p className="mcp-intro">内置服务{native.running ? '已启动' : '启动中'}。选择助手，完成一次配置后即可在对话中操作画布。</p>
    <ClientPicker value={client} onChange={value => { setClient(value); setNotice('') }}/>
    <div className="mcp-quick-start"><h3>连接当前项目</h3><p>将 <strong>{projectName}</strong> 授权给 {selected.name}。配置只需首次完成；重新启动 DisyLab 后需再次授权项目。</p><div className="mcp-quick-permissions"><label><input type="checkbox" checked={write} onChange={e => { setWrite(e.target.checked); if (!e.target.checked) setGenerate(false) }}/>允许修改画布</label><label><input type="checkbox" checked={generate} disabled={!write} onChange={e => setGenerate(e.target.checked)}/>允许模型生成（可能扣费）</label></div><button type="button" className="mcp-primary-button" disabled={pending || connection.busy || !native.running} onClick={() => void connectNow()}><Plug size={15}/>{pending ? '连接中…' : client === 'codex' ? '授权项目并打开 Codex' : `配置并授权 ${selected.name}`}</button>{notice && <p role="status" className="mcp-copy-notice">{notice}</p>}{connection.error && <p role="alert" className="mcp-connection-error">{connection.error}</p>}<p className="mcp-quick-next">{client === 'codex' ? '然后在 Codex 新建对话，发送“连接 DisyLab”。这里无需点击链接，也无需刷新页面。' : `然后在 ${selected.name} 新建对话，发送“连接 DisyLab”。`}</p></div>
    <details className="mcp-advanced-setup"><summary>手动配置、素材目录与使用示例</summary>
    <ol className="mcp-setup-steps">
      <li><h3>连接 {selected.name}<span className="mcp-step-hint">仅首次需要</span></h3><p>直接使用桌面端内置服务，无须安装 Node.js。</p><div className="mcp-config-actions"><button type="button" disabled={pending} onClick={() => void install()}><Plug size={14}/>{pending ? '配置中…' : `配置 ${selected.name}`}</button>{configuration && <McpCopyButton value={configuration.config} label="复制配置" showLabel/>}</div>{notice && <p role="status" className="mcp-copy-notice">{notice}</p>}<details><summary>查看配置位置与内容</summary><p className="mcp-file-path">{configuration?.path}</p><pre tabIndex={0}>{configuration?.config}</pre><p>启用 disylab-desktop 后新建对话。程序移动或重装到其他目录后，重新点击配置。</p></details></li>
      <li><h3>授权当前项目</h3><div className="mcp-native-permissions"><p>将授权：<strong>{projectName}</strong>。读取仅限此项目。</p><label><input type="checkbox" checked={write} onChange={e => { setWrite(e.target.checked); if (!e.target.checked) setGenerate(false) }}/>允许创建和修改画布</label><label><input type="checkbox" checked={generate} disabled={!write} onChange={e => setGenerate(e.target.checked)}/>允许模型生成<span>会使用 HFSY 额度</span></label><button className="mcp-primary-button" type="button" disabled={connection.busy || !native.running} onClick={() => void connection.connect(write, generate)}>{native.grant ? '更新当前项目授权' : '授权当前项目'}</button></div>{native.clients.length > 0 && <p className="mcp-copy-notice" role="status">客户端在线：{native.clients.join('、')}</p>}{connection.error && <p role="alert" className="mcp-connection-error">{connection.error}</p>}</li>
      <li><h3>开始创作</h3><div className="mcp-example-list">{examples.map(example => <McpCopyButton key={example} value={example} label="复制创作示例">{example}</McpCopyButton>)}</div></li>
    </ol>
    <p className="mcp-connection-note">使用期间保持 DisyLab 打开。关闭程序或撤销授权后，助手无法继续操作画布。生成任务超时后请查询原任务。</p><details><summary>素材如何返回与导入？</summary><p>取回的原图、视频和音频保存在下方素材交换目录。图片会尽可能直接显示在对话中，视频返回文件路径。将本地素材放入该目录后，可让助手导入画布。</p><p className="mcp-file-path">{native.exports}</p><McpCopyButton value={native.exports} label="复制素材目录" showLabel/></details>
    </details>
  </section>
}

export function McpConnectionIndicator({ connection, projectId, onOpen }: { connection: ReturnType<typeof useMcpConnection>; projectId: string; onOpen: () => void }) {
  useLocale()
  if (!connection.session && !connection.ticket && !connection.hasConnectionHistory) return null
  const otherProject = !!connection.session && connection.session.projectId !== projectId
  const connected = !!connection.session && connection.status === '已连接'
  const status = connection.session ? connected && otherProject ? '已连接其他项目' : connection.status : connection.ticket ? '待授权' : '未连接'
  const permissions = connection.session ? ['读取', ...(connection.session.write ? ['修改'] : []), ...(connection.session.generate ? ['生成'] : [])].map(value => translateUi(value)).join(' / ') : ''
  const detail = translateUi(connection.session ? `授权项目：${connection.session.projectName}；权限：${permissions}${otherProject ? translateUi('。当前画布不在授权项目中') : ''}` : '点击打开 MCP 连接设置')
  return <button type="button" className={`floating-chrome mcp-connection-indicator ${connected && !otherProject ? 'is-connected' : connection.session || connection.ticket ? 'is-attention' : ''}`} aria-label={`MCP ${translateUi(status)}，点击管理连接`} title={`${detail}。点击管理连接`} onClick={onOpen}><span className="mcp-indicator-dot" aria-hidden="true"/><Plug size={13} aria-hidden="true"/><span role="status">MCP {status}</span></button>
}

export function McpCopyButton({ value, label, children, showLabel = false }: { value: string; label: string; children?: ReactNode; showLabel?: boolean }) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'success' | 'error'>('idle')
  const errorId = useId()
  useEffect(() => { setStatus('idle') }, [value])
  useEffect(() => {
    if (status !== 'success') return
    const timer = window.setTimeout(() => setStatus('idle'), 2500)
    return () => window.clearTimeout(timer)
  }, [status])
  const copy = async () => {
    setStatus('pending')
    try { await navigator.clipboard.writeText(value); setStatus('success') }
    catch { setStatus('error') }
  }
  const feedback = status === 'success' ? '已复制' : status === 'pending' ? '复制中…' : status === 'error' ? '重试复制' : ''
  return <span className={`mcp-copy-control${children ? ' is-example' : ''}`}>
    <button type="button" className={`mcp-copy-button${status === 'success' ? ' is-copied' : ''}`} aria-label={feedback ? `${label}：${feedback}` : label} aria-describedby={status === 'error' ? errorId : undefined} disabled={status === 'pending'} onClick={() => void copy()} title={feedback || label}>
      {children && <span>{children}</span>}
      <span className="mcp-copy-button-result">{status === 'success' ? <Check size={14}/> : <Copy size={14}/>}<span role="status">{feedback || (showLabel ? label : '')}</span></span>
    </button>
    {status === 'error' && <span id={errorId} className="mcp-copy-error" role="alert">复制失败，请选中文字手动复制。</span>}
  </span>
}

export function McpConnectionPanel(props: { connection: ReturnType<typeof useMcpConnection>; projectName: string }) {
  return props.connection.native ? <NativeMcpPanel {...props}/> : <WebMcpPanel {...props}/>
}
function WebMcpPanel({ connection, projectName }: { connection: ReturnType<typeof useMcpConnection>; projectName: string }) {
  const firstMessage = translateUi(createMcpConnectionMessage(window.location.origin), useLocale())
  const [client, setClient] = useState<McpClient>('codex')
  const selected = clients.find(row => row.id === client)!
  const [linkValue, setLinkValue] = useState(''), [linkError, setLinkError] = useState('')
  const [directory, setDirectory] = useState(''), [nodePath, setNodePath] = useState('node')
  const [notice, setNotice] = useState('')
  const root = directory.trim().replace(/[\\/]+$/, '')
  const config = /^(?:[A-Za-z]:[\\/]|\/)/.test(root) ? JSON.stringify({ mcpServers: { disylab: { type: 'stdio', command: nodePath.trim() || 'node', args: [`${root}/scripts/mcp/server.mjs`, '--workspace', root, '--exports-dir', `${root}/artifacts/disylab-mcp`] } } }, null, 2) : ''
  const download = () => {
    const url = URL.createObjectURL(new Blob([config + '\n'], { type: 'application/json' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'disylab-mcp.json'; anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice('已下载配置；在客户端合并 disylab 条目，保留已有连接器。')
  }
  return <section className="mcp-settings-panel" aria-label="MCP 连接指南">
    <div className="mcp-connection-status" role="status"><span className={connection.status === '已连接' ? 'is-connected' : ''}/><strong>{connection.status}</strong><small>{connection.session?.projectName || `当前项目：${projectName}`}</small>{connection.session && <button type="button" className="image-option-chip" onClick={connection.disconnect}>断开连接</button>}</div>
    <p className="mcp-intro">选择你使用的 AI 助手。连接后，在对话里操作画布、生成内容并取回素材。</p>
    <ClientPicker value={client} onChange={value => { setClient(value); setNotice('') }}/>
    <div className="mcp-quick-start"><h3>{`在当前浏览器连接 ${selected.name}`}</h3><p>线上网页也能连接，但需要在同一台电脑运行本地 MCP 服务；只打开网站还不能直接连接。</p><div className="mcp-quick-step"><span>1</span><div><strong>首次配置本地服务</strong><p>在本机 DisyLab 源码目录运行此命令。已配置过可跳过。</p><div className="mcp-code-row"><code>{selected.install}</code><McpCopyButton value={selected.install} label="复制首次配置命令"/></div></div></div><div className="mcp-quick-step"><span>2</span><div><strong>{`在 ${selected.name} 新建对话并发送`}</strong><div className="mcp-code-row"><code>连接当前 DisyLab 项目，先不要生成。</code><McpCopyButton value={firstMessage} label="复制连接指令"/></div></div></div><div className="mcp-quick-step"><span>3</span><div><strong>{`点击 ${selected.name} 回复中的链接`}</strong><p>链接会带你回到 DisyLab，确认当前项目权限后完成连接。<b>刷新当前网页不会连接。</b>如果链接在另一个浏览器打开，用下方“在当前浏览器连接”粘贴完整链接。</p></div></div></div>
    <details className="mcp-browser-help"><summary>链接在别的浏览器打开了？</summary><form className="mcp-link-receiver" onSubmit={event => { event.preventDefault(); try { connection.receiveLink(linkValue); setLinkValue(''); setLinkError('') } catch (error) { setLinkError(error instanceof Error ? error.message : '无法识别连接链接') } }}>
      <label htmlFor="mcp-connection-link">在当前浏览器连接</label>
      <p>链接在其他浏览器打开了？把 AI 助手返回的完整链接粘贴到这里，在当前画布确认授权。Edge、Chrome 都可以，无需浏览器扩展。</p>
      <div><input id="mcp-connection-link" value={linkValue} onChange={event => { setLinkValue(event.target.value); setLinkError('') }} placeholder="粘贴 AI 助手返回的连接链接" autoComplete="off" spellCheck={false} inputMode="url" aria-describedby={linkError ? 'mcp-connection-link-error' : undefined}/><button type="submit" className="image-option-chip" disabled={!linkValue.trim() || connection.busy}>继续授权</button></div>
      {linkError && <p id="mcp-connection-link-error" className="mcp-connection-error" role="alert">{linkError}</p>}
    </form></details>
    {connection.ticket && <div className="mcp-authorization-pending" role="status"><span>已收到连接链接，等待确认项目权限。</span><button type="button" className="image-option-chip" onClick={() => connection.setAuthorizationOpen(true)}>确认项目授权</button></div>}
    {connection.session && <p className="mcp-permissions">当前权限：读取{connection.session.write ? '、修改画布' : ''}{connection.session.generate ? '、模型生成' : '；模型生成未授权'}。调整权限时，请在客户端获取新链接后重新授权。</p>}
    {connection.error && <p className="mcp-connection-error" role="alert">{connection.error}</p>}
    <details className="mcp-advanced-setup"><summary>详细安装、使用示例与常见问题</summary>
    <ol className="mcp-setup-steps">
      <li><h3>首次安装<span className="mcp-step-hint">已配置过可跳过</span></h3>
        <p>在本机 DisyLab 源码目录运行：</p><div className="mcp-code-row"><code>{selected.install}</code><McpCopyButton value={selected.install} label={`复制 ${selected.name} 安装命令`}/></div><p>{client === 'codex' ? '完成后在 Codex 新建对话。' : `在 ${selected.name} 的 MCP 设置中启用 disylab，再新建对话。`}</p>
        <details><summary>还没有安装环境？</summary><p>在 AI 客户端所在电脑上下载 <a href="https://github.com/TyaAsh/DisyLab-Canvas" target="_blank" rel="noreferrer">DisyLab 源码</a>，安装 Node.js 22.12 或更新版本。在源码目录运行 <code>npm install</code>，再执行上方安装命令。DisyLab 仍在浏览器使用，无须安装 DisyLab 桌面端。</p></details>
        {client !== 'codex' && <details><summary>手动配置或下载 JSON</summary><p>{client === 'workbuddy' ? 'WorkBuddy：连接器 → 自定义连接器 → 配置 MCP。' : 'Grok Build：Customize → MCP，全局配置文件为 ~/.cursor/mcp.json。'}合并 disylab 条目，保留已有连接器。</p><label className="mcp-path-field">本机 DisyLab 源码目录<input value={directory} onChange={event => setDirectory(event.target.value)} placeholder="例如 D:\DisyLab-Canvas" spellCheck={false}/></label><label className="mcp-path-field">Node 启动命令或绝对路径<input value={nodePath} onChange={event => setNodePath(event.target.value)} placeholder="node" spellCheck={false}/></label>{config ? <><pre tabIndex={0}>{config}</pre><div className="mcp-config-actions"><McpCopyButton value={config} label="复制配置" showLabel/><button type="button" onClick={download}><Download size={13}/>下载 JSON</button></div>{notice && <p className="mcp-copy-notice" role="status">{notice}</p>}</> : <p>填写源码目录的绝对路径后生成配置，或运行 <code>npm run mcp:config</code>。</p>}</details>}
      </li>
      <li><h3>连接你的项目</h3><p>向 {selected.name} 发送：</p><div className="mcp-code-row"><code>连接当前 DisyLab 项目，先不要生成。</code><McpCopyButton value={firstMessage} label="复制连接指令"/></div><p>在当前浏览器打开返回链接，确认项目后点击“连接当前项目”。链接五分钟有效；需要修改或生成时，选择对应权限。</p></li>
      <li><h3>开始创作</h3><div className="mcp-example-list">{['看看当前画布，解释节点之间的关系。', '添加三张产品场景图节点，先写提示词，不生成。', '生成第二个图片节点，完成后把原图取回给我。', '添加一个产品展示视频节点，先写镜头和动作提示词，不生成。', '把这张图片连到视频节点，按已启用模型支持的规格生成，完成后把视频文件取回给我。'].map(example => <McpCopyButton key={example} value={example} label="复制创作示例">{example}</McpCopyButton>)}</div><p>视频生成前，请配置可用的视频连接，并在授权时允许模型生成。视频以文件返回；对话内能否直接播放取决于客户端。</p></li>
    </ol>
    <div className="mcp-help-section">
    <p className="mcp-connection-note">连接期间保持网页和客户端打开。每个网页标签页连接一个客户端；同时使用多个助手时，分别打开标签页授权。图片可直接回传，视频和音频返回文件；预览方式取决于客户端。</p>
    <details><summary>线上网页能使用吗？</summary><p>可以。打开线上 DisyLab，在同一台电脑的 Codex、Grok Build 或 WorkBuddy 中配置本机 MCP 服务，再通过连接链接授权网页里的项目。每位使用者都需要完成自己的本机配置；仅打开网站不能自动接入客户端。</p><p>网页和客户端须保持打开，项目需在该浏览器中可访问。目前支持现有正式站点；其他域名需要适配。无需本机配置的远程连接、跨设备访问和关闭网页后的后台执行尚未提供。</p></details>
    <details><summary>连接失败怎么办？</summary><p>先确认客户端已启用 disylab，并能看到工具列表；再获取新的连接链接。浏览器询问本机网络访问时，允许 DisyLab 访问本机服务。远程云任务无法访问你电脑上的服务，需使用本机客户端。停止等待不一定能撤销厂商已受理的生成。</p><a href="https://github.com/TyaAsh/DisyLab-Canvas/blob/main/docs/disylab-mcp.md" target="_blank" rel="noreferrer">查看完整使用说明</a></details>
    </div>
    {!!connection.activities.length && <details><summary>最近操作</summary><ul>{connection.activities.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></details>}
    </details>

  </section>
}
