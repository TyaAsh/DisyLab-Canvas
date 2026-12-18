import { useEffect, useId, useState, type ReactNode } from 'react'
import { Check, Copy, Download, Plug } from 'lucide-react'
import type { useMcpConnection } from './useMcpConnection'
import './mcp-connection.css'

const firstMessage = '连接 DisyLab，读取我授权的当前画布。'
type Client = 'codex' | 'workbuddy' | 'other'

export function McpConnectionIndicator({ connection, projectId, onOpen }: { connection: ReturnType<typeof useMcpConnection>; projectId: string; onOpen: () => void }) {
  if (!connection.session && !connection.ticket && !connection.hasConnectionHistory) return null
  const otherProject = !!connection.session && connection.session.projectId !== projectId
  const connected = !!connection.session && connection.status === '已连接'
  const status = connection.session ? connected && otherProject ? '已连接其他项目' : connection.status : connection.ticket ? '待授权' : '未连接'
  const permissions = connection.session ? ['读取', ...(connection.session.write ? ['修改'] : []), ...(connection.session.generate ? ['生成'] : [])].join('、') : ''
  const detail = connection.session ? `授权项目：${connection.session.projectName}；权限：${permissions}${otherProject ? '。当前画布不在授权项目中' : ''}` : '点击打开 MCP 连接设置'
  return <button type="button" className={`floating-chrome mcp-connection-indicator ${connected && !otherProject ? 'is-connected' : connection.session || connection.ticket ? 'is-attention' : ''}`} aria-label={`MCP ${status}，点击管理连接`} title={`${detail}。点击管理连接`} onClick={onOpen}><span className="mcp-indicator-dot" aria-hidden="true"/><Plug size={13} aria-hidden="true"/><span role="status">MCP {status}</span></button>
}

function McpCopyButton({ value, label, children, showLabel = false }: { value: string; label: string; children?: ReactNode; showLabel?: boolean }) {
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

export function McpConnectionPanel({ connection, projectName }: { connection: ReturnType<typeof useMcpConnection>; projectName: string }) {
  const [client, setClient] = useState<Client>('codex')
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
    <form className="mcp-link-receiver" onSubmit={event => { event.preventDefault(); try { connection.receiveLink(linkValue); setLinkValue(''); setLinkError('') } catch (error) { setLinkError(error instanceof Error ? error.message : '无法识别连接链接') } }}>
      <label htmlFor="mcp-connection-link">在当前浏览器连接</label>
      <p>链接在其他浏览器打开了？把 AI 助手返回的完整链接粘贴到这里，在当前画布确认授权。Edge、Chrome 都可以，无需浏览器扩展。</p>
      <div><input id="mcp-connection-link" value={linkValue} onChange={event => { setLinkValue(event.target.value); setLinkError('') }} placeholder="粘贴 AI 助手返回的连接链接" autoComplete="off" spellCheck={false} inputMode="url" aria-describedby={linkError ? 'mcp-connection-link-error' : undefined}/><button type="submit" className="image-option-chip" disabled={!linkValue.trim() || connection.busy}>继续授权</button></div>
      {linkError && <p id="mcp-connection-link-error" className="mcp-connection-error" role="alert">{linkError}</p>}
    </form>
    {connection.ticket && <div className="mcp-authorization-pending" role="status"><span>已收到连接链接，等待确认项目权限。</span><button type="button" className="image-option-chip" onClick={() => connection.setAuthorizationOpen(true)}>确认项目授权</button></div>}
    {connection.session && <p className="mcp-permissions">当前权限：读取{connection.session.write ? '、修改画布' : ''}{connection.session.generate ? '、模型生成' : '；模型生成未授权'}。调整权限时，请在客户端获取新链接后重新授权。</p>}
    {connection.error && <p className="mcp-connection-error" role="alert">{connection.error}</p>}
    <div className="mcp-client-picker" role="group" aria-label="选择 MCP 客户端">
      {([['codex', 'Codex', '编程与画布协作'], ['workbuddy', 'WorkBuddy', '办公与素材创作'], ['other', '其他客户端', '支持本地 MCP 的助手']] as const).map(([id, name, detail]) => <button key={id} type="button" aria-label={name} aria-pressed={client === id} className={client === id ? 'is-active' : ''} onClick={() => { setClient(id); setNotice('') }}>
        <span className="mcp-client-brand">{id === 'codex' ? <><img className="mcp-codex-logo is-on-dark" src="/brands/codex-white.svg" alt="Codex"/><img className="mcp-codex-logo is-on-light" src="/brands/codex-black.svg" alt="Codex"/></> : id === 'workbuddy' ? <><img className="mcp-workbuddy-logo" src="/brands/workbuddy.svg" alt=""/><strong>WorkBuddy</strong></> : <><span className="mcp-generic-logo"><Plug size={21}/></span><strong>其他客户端</strong></>}</span>
        <small>{detail}</small><span className="mcp-client-check" aria-hidden="true">{client === id && <Check size={12}/>}</span>
      </button>)}
    </div>
    <ol className="mcp-setup-steps">
      <li><h3>首次安装<span className="mcp-step-hint">已配置过可跳过</span></h3>
        {client !== 'other' && <><p>在本机 DisyLab 源码目录运行：</p><div className="mcp-code-row"><code>{client === 'codex' ? 'npm run mcp:install' : 'npm run mcp:install:workbuddy'}</code><McpCopyButton value={client === 'codex' ? 'npm run mcp:install' : 'npm run mcp:install:workbuddy'} label={`复制 ${client === 'codex' ? 'Codex' : 'WorkBuddy'} 安装命令`}/></div><p>{client === 'codex' ? '完成后在 Codex 新建对话。' : '完成后到 WorkBuddy「连接器 → 自定义连接器」启用 disylab，再新建对话。'}</p></>}
        <details><summary>还没有安装环境？</summary><p>在 AI 客户端所在电脑上下载 <a href="https://github.com/TyaAsh/DisyLab-Canvas" target="_blank" rel="noreferrer">DisyLab 源码</a>，安装 Node.js 22.12 或更新版本。在源码目录运行 <code>npm install</code>，再执行上方安装命令。DisyLab 仍在浏览器使用，无须安装 DisyLab 桌面端。</p></details>
        {client !== 'codex' && <><details open={client === 'other' ? true : undefined}><summary>手动配置或下载 JSON</summary><p>{client === 'workbuddy' ? 'WorkBuddy：连接器 → 自定义连接器 → 配置 MCP，将 disylab 配置合并进去。' : '添加本地 stdio MCP 服务。仅支持远程 URL 的客户端暂不能使用本机桥接。'}</p><label className="mcp-path-field">本机 DisyLab 源码目录<input value={directory} onChange={event => setDirectory(event.target.value)} placeholder="例如 D:\DisyLab-Canvas 或 /Users/你/DisyLab-Canvas" spellCheck={false}/></label><label className="mcp-path-field">Node 启动命令或绝对路径<input value={nodePath} onChange={event => setNodePath(event.target.value)} placeholder="node" spellCheck={false}/></label>{config ? <><pre tabIndex={0}>{config}</pre><div className="mcp-config-actions"><McpCopyButton value={config} label="复制配置" showLabel/><button type="button" onClick={download}><Download size={13}/>下载 JSON</button></div>{notice && <p className="mcp-copy-notice" role="status">{notice}</p>}<p>合并 disylab 条目并保留已有连接器，再保存、启用。目录须存在；下载配置不会安装服务。</p></> : <p>填写源码目录的绝对路径后生成配置，或运行 <code>npm run mcp:config</code> 获取本机真实路径。</p>}</details></>}
      </li>
      <li><h3>连接你的项目</h3><p>向{client === 'codex' ? ' Codex' : client === 'workbuddy' ? ' WorkBuddy' : ' AI 助手'}发送：</p><div className="mcp-code-row"><code>{firstMessage}</code><McpCopyButton value={firstMessage} label="复制连接指令"/></div><p>在当前浏览器打开返回的链接，或将链接粘贴到本页上方的“在当前浏览器连接”。确认项目后点击“连接当前项目”。链接五分钟有效，默认只读；需要修改或生成时再选择对应权限。</p></li>
      <li><h3>开始创作</h3><div className="mcp-example-list">{['看看当前画布，解释节点之间的关系。', '添加三张产品场景图节点，先写提示词，不生成。', '生成第二个图片节点，完成后把原图取回给我。', '添加一个产品展示视频节点，先写镜头和动作提示词，不生成。', '把这张图片连到视频节点，按已启用模型支持的规格生成，完成后把视频文件取回给我。'].map(example => <McpCopyButton key={example} value={example} label="复制创作示例">{example}</McpCopyButton>)}</div><p>视频生成前，请在 API 设置中启用视频模型，并在连接时允许模型生成。视频以文件返回；对话内能否直接播放取决于客户端。</p></li>
    </ol>
    <p className="mcp-connection-note">连接期间保持网页和客户端打开。每个网页标签页连接一个客户端；同时使用 Codex 和 WorkBuddy 时，分别打开标签页授权。图片可直接回传，视频和音频返回文件；预览方式取决于客户端。</p>
    <details><summary>线上网页能使用吗？</summary><p>可以。打开线上 DisyLab，在同一台电脑的 Codex 或 WorkBuddy 中配置本机 MCP 服务，再通过连接链接授权网页里的项目。每位使用者都需要完成自己的本机配置；仅打开网站不能自动接入客户端。</p><p>网页和客户端须保持打开，项目需在该浏览器中可访问。目前支持现有正式站点；其他域名需要适配。无需本机配置的远程连接、跨设备访问和关闭网页后的后台执行尚未提供。</p></details>
    <details><summary>连接失败怎么办？</summary><p>先确认客户端已启用 disylab，并能看到工具列表；再获取新的连接链接。浏览器询问本机网络访问时，允许 DisyLab 访问本机服务。远程云任务无法访问你电脑上的服务，需使用本机客户端。停止等待不一定能撤销厂商已受理的生成。</p><a href="https://github.com/TyaAsh/DisyLab-Canvas/blob/main/docs/disylab-mcp.md" target="_blank" rel="noreferrer">查看完整使用说明</a></details>
    {!!connection.activities.length && <details><summary>最近操作</summary><ul>{connection.activities.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></details>}

  </section>
}
