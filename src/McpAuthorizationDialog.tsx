import { useEffect, useRef, useState } from 'react'
import { Plug, X } from 'lucide-react'
import type { useMcpConnection } from './useMcpConnection'
import './mcp-connection.css'

export function McpAuthorizationDialog({ connection, projectId, projectName }: { connection: ReturnType<typeof useMcpConnection>; projectId: string; projectName: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [write, setWrite] = useState(false), [generate, setGenerate] = useState(false)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  useEffect(() => { setWrite(false); setGenerate(false) }, [projectId, connection.ticket])
  const close = () => { if (!connection.busy) connection.setAuthorizationOpen(false) }
  return <dialog ref={dialog} className="mcp-authorization-dialog" aria-labelledby="mcp-authorization-title" aria-describedby="mcp-authorization-description" onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); close() }}>
    <header><span><Plug size={18}/><strong id="mcp-authorization-title">授权连接 DisyLab</strong></span><button type="button" aria-label="关闭项目授权" disabled={connection.busy} onClick={close}><X size={18}/></button></header>
    <div className="mcp-authorization-body">
      <p id="mcp-authorization-description">允许发起连接的 AI 助手访问当前项目。请确认这是你刚刚获取的连接链接。</p>
      <div className="mcp-authorization-project"><small>当前项目</small><strong>{projectName}</strong><small>{window.location.origin}</small></div>
      <div className="mcp-authorization-permissions"><p>默认仅允许读取画布和素材。</p><label><input type="checkbox" checked={write} onChange={event => setWrite(event.target.checked)} disabled={connection.busy}/>允许创建和修改画布节点</label><label><input type="checkbox" checked={generate} onChange={event => setGenerate(event.target.checked)} disabled={connection.busy}/>允许模型生成（会使用厂商额度）</label></div>
      {connection.session && <p>连接后将替换这个标签页原有的 MCP 会话。</p>}
      <small>API Key 保留在 DisyLab。切换项目请先关闭弹窗，进入目标项目后再次确认授权。</small>
      {connection.error && <p className="mcp-connection-error" role="alert">{connection.error}</p>}
    </div>
    <footer><button type="button" className="image-option-chip" disabled={connection.busy} onClick={close}>暂不连接</button><button type="button" className="agent-plan-confirm" disabled={connection.busy} onClick={() => void connection.connect(write, generate)}>{connection.busy ? '正在连接…' : '连接当前项目'}</button></footer>
  </dialog>
}
