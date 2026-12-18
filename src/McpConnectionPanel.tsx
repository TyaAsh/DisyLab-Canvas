import { useState } from 'react'
import { Check, Copy, Download, Plug } from 'lucide-react'
import type { useMcpConnection } from './useMcpConnection'
import './mcp-connection.css'

const firstMessage = '连接 DisyLab，读取我授权的当前画布。'
type Client = 'codex' | 'workbuddy' | 'other'

export function McpConnectionPanel({ connection, projectName }: { connection: ReturnType<typeof useMcpConnection>; projectName: string }) {
  const [client, setClient] = useState<Client>('codex')
  const [write, setWrite] = useState(true), [generate, setGenerate] = useState(false)
  const [directory, setDirectory] = useState(''), [nodePath, setNodePath] = useState('node')
  const [notice, setNotice] = useState('')
  const root = directory.trim().replace(/[\\/]+$/, '')
  const config = /^(?:[A-Za-z]:[\\/]|\/)/.test(root) ? JSON.stringify({ mcpServers: { disylab: { type: 'stdio', command: nodePath.trim() || 'node', args: [`${root}/scripts/mcp/server.mjs`, '--workspace', root, '--exports-dir', `${root}/artifacts/disylab-mcp`] } } }, null, 2) : ''
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); setNotice('已复制') }
    catch { setNotice('复制未成功，请选中下方内容手动复制。') }
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([config + '\n'], { type: 'application/json' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'disylab-mcp.json'; anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice('已下载配置；在客户端合并 disylab 条目，保留已有连接器。')
  }
  return <section className="mcp-settings-panel" aria-label="MCP 连接指南">
    <div className="mcp-connection-status" role="status"><span className={connection.status === '已连接' ? 'is-connected' : ''}/><strong>{connection.status}</strong><small>{connection.session?.projectName || `当前项目：${projectName}`}</small>{connection.session && <button type="button" className="image-option-chip" onClick={connection.disconnect}>断开连接</button>}</div>
    <p className="mcp-intro">选择你使用的 AI 助手。连接后，在对话里操作画布、生成内容并取回素材。</p>
    {connection.ticket && <section className="mcp-project-grant" aria-label="项目授权"><h3>连接当前项目</h3><p>将要授权：<strong>{projectName}</strong>。如需其他项目，请先关闭设置并切换项目，再回到这里。</p>{connection.session && <p>连接后将替换此网页原有的 MCP 会话。</p>}<label><input type="checkbox" checked={write} onChange={event => setWrite(event.target.checked)}/>允许创建和修改画布节点</label><label><input type="checkbox" checked={generate} onChange={event => setGenerate(event.target.checked)}/>允许使用已配置模型生成（会使用厂商额度）</label><small>读取仅限这个项目。API Key 保留在 DisyLab。</small><button type="button" className="agent-plan-confirm" disabled={connection.busy} onClick={() => void connection.connect(write, generate)}>{connection.busy ? '正在连接…' : '连接当前项目'}</button></section>}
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
        {client !== 'other' && <><p>在本机 DisyLab 源码目录运行：</p><div className="mcp-code-row"><code>{client === 'codex' ? 'npm run mcp:install' : 'npm run mcp:install:workbuddy'}</code><button type="button" aria-label={`复制 ${client === 'codex' ? 'Codex' : 'WorkBuddy'} 安装命令`} onClick={() => void copy(client === 'codex' ? 'npm run mcp:install' : 'npm run mcp:install:workbuddy')}><Copy size={14}/></button></div><p>{client === 'codex' ? '完成后在 Codex 新建对话。' : '完成后到 WorkBuddy「连接器 → 自定义连接器」启用 disylab，再新建对话。'}</p></>}
        <details><summary>还没有安装环境？</summary><p>在 AI 客户端所在电脑上下载 <a href="https://github.com/TyaAsh/DisyLab-Canvas" target="_blank" rel="noreferrer">DisyLab 源码</a>，安装 Node.js 22.12 或更新版本。在源码目录运行 <code>npm install</code>，再执行上方安装命令。DisyLab 仍在浏览器使用，无须安装 DisyLab 桌面端。</p></details>
        {client !== 'codex' && <><details open={client === 'other' ? true : undefined}><summary>手动配置或下载 JSON</summary><p>{client === 'workbuddy' ? 'WorkBuddy：连接器 → 自定义连接器 → 配置 MCP，将 disylab 配置合并进去。' : '添加本地 stdio MCP 服务。仅支持远程 URL 的客户端暂不能使用本机桥接。'}</p><label className="mcp-path-field">本机 DisyLab 源码目录<input value={directory} onChange={event => setDirectory(event.target.value)} placeholder="例如 D:\DisyLab-Canvas 或 /Users/你/DisyLab-Canvas" spellCheck={false}/></label><label className="mcp-path-field">Node 启动命令或绝对路径<input value={nodePath} onChange={event => setNodePath(event.target.value)} placeholder="node" spellCheck={false}/></label>{config ? <><pre tabIndex={0}>{config}</pre><div className="mcp-config-actions"><button type="button" onClick={() => void copy(config)}><Copy size={13}/>复制配置</button><button type="button" onClick={download}><Download size={13}/>下载 JSON</button></div><p>合并 disylab 条目并保留已有连接器，再保存、启用。目录须存在；下载配置不会安装服务。</p></> : <p>填写源码目录的绝对路径后生成配置，或运行 <code>npm run mcp:config</code> 获取本机真实路径。</p>}</details></>}
      </li>
      <li><h3>连接你的项目</h3><p>向{client === 'codex' ? ' Codex' : client === 'workbuddy' ? ' WorkBuddy' : ' AI 助手'}发送：</p><div className="mcp-code-row"><code>{firstMessage}</code><button type="button" aria-label="复制连接指令" onClick={() => void copy(firstMessage)}><Copy size={14}/></button></div><p>打开返回的链接，确认项目并点击“连接当前项目”。链接五分钟有效；需要生成时勾选生成权限。</p></li>
      <li><h3>开始创作</h3><div className="mcp-example-list">{['看看当前画布，解释节点之间的关系。', '添加三张产品场景图节点，先写提示词，不生成。', '生成第二个图片节点，完成后把原图取回给我。'].map(example => <button key={example} type="button" onClick={() => void copy(example)} title="复制到剪贴板"><span>{example}</span><Copy size={13}/></button>)}</div></li>
    </ol>
    <p className="mcp-connection-note">连接期间保持网页和客户端打开。每个网页标签页连接一个客户端；同时使用 Codex 和 WorkBuddy 时，分别打开标签页授权。图片可直接回传，视频和音频返回文件；预览方式取决于客户端。</p>
    <details><summary>连接失败怎么办？</summary><p>先确认客户端已启用 disylab，并能看到工具列表；再获取新的连接链接。浏览器询问本机网络访问时，允许 DisyLab 访问本机服务。远程云任务无法访问你电脑上的服务，需使用本机客户端。停止等待不一定能撤销厂商已受理的生成。</p><a href="https://github.com/TyaAsh/DisyLab-Canvas/blob/main/docs/disylab-mcp.md" target="_blank" rel="noreferrer">查看完整使用说明</a></details>
    {!!connection.activities.length && <details><summary>最近操作</summary><ul>{connection.activities.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></details>}
    <div className="mcp-copy-notice" role="status">{notice && <><Check size={13}/>{notice}</>}</div>
  </section>
}
