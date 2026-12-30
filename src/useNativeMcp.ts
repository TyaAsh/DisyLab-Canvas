import { useEffect, useRef, useState } from 'react'
import { createMcpWorkspace, type McpCommand, type McpWorkspace } from './mcpWorkspace'
import { nativeInvoke } from './desktopNative'

type Grant = { projectId: string; projectName: string; write: boolean; generate: boolean }
export function useNativeMcp(enabled: boolean, workspace: McpWorkspace, project: { id: string; name: string; canvasId: string }) {
  const source = useRef(workspace); source.current = workspace
  const currentGrant = useRef<Grant | null>(null)
  const [grant, setGrant] = useState<Grant | null>(null), [clients, setClients] = useState<string[]>([])
  const [running, setRunning] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false), [activities, setActivities] = useState<string[]>([]), [exports, setExports] = useState('')
  const adapter = useRef<ReturnType<typeof createMcpWorkspace> | null>(null)
  const acceptGrant = (next: Grant | null) => {
    currentGrant.current = next; setGrant(next)
    adapter.current = next ? createMcpWorkspace(() => ({ ...source.current, activity: message => { source.current.activity(message); setActivities(rows => [message, ...rows].slice(0, 8)) } }), { ...next, isActive: () => currentGrant.current === next }) : null
  }
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    const unlisten: (() => void)[] = []
    void import('@tauri-apps/api/event').then(async ({ listen }) => {
      const command = await listen<McpCommand>('desktop-mcp-command', async ({ payload }) => {
        let reply: { id: string; result?: unknown; error?: string }
        try {
          if (!adapter.current || payload.projectId !== currentGrant.current?.projectId) throw new Error('请先授权当前项目')
          reply = { id: payload.id, result: await adapter.current.handle(payload) }
        } catch (e) { reply = { id: payload.id, error: e instanceof Error ? e.message : '画布操作失败' } }
        await nativeInvoke('native_mcp_reply', reply).catch(() => undefined)
      })
      const opened = await listen('desktop-mcp-open', () => setOpen(true))
      if (disposed) { command(); opened() } else unlisten.push(command, opened)
    }).catch(e => setError(String(e)))
    const poll = async () => {
      try {
        const status = await nativeInvoke<{ running: boolean; grant: Grant | null; clients: string[]; exports: string }>('native_mcp_status')
        if (disposed) return
        setRunning(status.running); setClients(previous => previous.join('\n') === status.clients.join('\n') ? previous : status.clients); setExports(status.exports)
        if (JSON.stringify(currentGrant.current) !== JSON.stringify(status.grant)) acceptGrant(status.grant)
      } catch (e) { if (!disposed) setError(String(e)) }
    }
    void poll(); const timer = window.setInterval(() => void poll(), 3000)
    return () => { disposed = true; window.clearInterval(timer); unlisten.forEach(fn => fn()); currentGrant.current = null }
  }, [enabled])
  const authorize = async (write: boolean, generate: boolean) => {
    setBusy(true); setError('')
    try { const next = { projectId: project.id, projectName: project.name, write, generate: write && generate }; await nativeInvoke('native_mcp_authorize', { grant: next }); acceptGrant(next); return true }
    catch (e) { setError(String(e)); return false } finally { setBusy(false) }
  }
  const disconnect = async () => { setError(''); try { await nativeInvoke('native_mcp_authorize', { grant: null }); acceptGrant(null) } catch (e) { setError(String(e)) } }
  const configure = (client: string, install: boolean) => nativeInvoke<{ path: string; config: string; backup?: string }>('native_mcp_config', { client, install })
  const launchCodex = () => nativeInvoke<void>('native_mcp_launch_codex')
  return { grant, clients, running, exports, error, busy, open, setOpen, activities, authorize, disconnect, configure, launchCodex }
}
