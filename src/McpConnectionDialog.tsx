import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { useMcpConnection } from './useMcpConnection'
import './mcp-connection.css'

export function McpConnectionDialog({ connection, projectName }: { connection: ReturnType<typeof useMcpConnection>; projectName: string }) {
  const ref = useRef<HTMLDialogElement>(null), [write, setWrite] = useState(true), [generate, setGenerate] = useState(false)
  useEffect(() => { ref.current?.showModal(); return () => ref.current?.close() }, [])
  return <dialog ref={ref} className="mcp-connection-dialog" aria-label="连接 Codex" onCancel={() => connection.setOpen(false)}>
    <header><strong>连接 Codex</strong><button type="button" aria-label="关闭 Codex 连接" onClick={() => connection.setOpen(false)}><X size={17}/></button></header>
    <main><p>让 Codex 读取画布、协助创作，并把素材带回对话。连接期间请保持此网页打开。</p>
      <div className="mcp-connection-status" role="status"><span className={connection.status === '已连接' ? 'is-connected' : ''}/><strong>{connection.status}</strong>{connection.session && <small>{connection.session.projectName}</small>}</div>
      {connection.ticket ? <><p>即将授权：<strong>{projectName}</strong></p><label><input type="checkbox" checked={write} onChange={event => setWrite(event.target.checked)}/>允许创建和修改画布节点</label><label><input type="checkbox" checked={generate} onChange={event => setGenerate(event.target.checked)}/>允许使用已配置模型生成（会使用厂商额度）</label><small>读取仅限这个项目。API Key 保留在 DisyLab，不会通过 MCP 返回。</small></>
        : connection.session ? <p>已授权读取{connection.session.write ? '、修改' : ''}{connection.session.generate ? '和生成' : ''}。可随时断开连接；已提交给厂商的任务可能继续执行。</p>
        : <ol><li>在 Codex 中启用 DisyLab MCP。</li><li>对 Codex 说：“连接 DisyLab”。</li><li>打开它返回的链接，在这里授权当前项目。</li></ol>}
      {!connection.session && !connection.ticket && <details><summary>本机接入方式</summary><p>在 DisyLab 源码目录运行 <code>npm run mcp:install</code>，然后在 Codex 新建对话。无需安装 DisyLab 桌面端。</p></details>}
      {connection.error && <p className="mcp-connection-error" role="alert">{connection.error}</p>}
      {!!connection.activities.length && <details><summary>最近操作</summary><ul>{connection.activities.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></details>}
    </main><footer>{connection.session && <button type="button" className="image-option-chip" onClick={connection.disconnect}>断开连接</button>}{connection.ticket ? <button type="button" className="agent-plan-confirm" disabled={connection.busy} onClick={() => void connection.connect(write, generate)}>{connection.busy ? '正在连接…' : '连接当前项目'}</button> : <button type="button" className="image-option-chip" onClick={() => connection.setOpen(false)}>完成</button>}</footer>
  </dialog>
}
