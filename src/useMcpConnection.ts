import { useEffect, useRef, useState } from 'react'
import { createMcpWorkspace, type McpCommand, type McpWorkspace } from './mcpWorkspace'
import { parseMcpConnectionLink, parseMcpTicket, type McpTicket } from './mcpPairing'
import { isDesktopApp } from './providerTransport'
import { useNativeMcp } from './useNativeMcp'

type Session = { port: number; token: string; projectId: string; projectName: string; write: boolean; generate: boolean }
const SESSION_KEY = 'disylab.mcp.session.v1'
const sessionValid = (value: unknown): value is Session => !!value && typeof value === 'object' && Number.isInteger((value as Session).port) && (value as Session).port > 0 && (value as Session).port < 65536 && /^[\w-]{43}$/.test((value as Session).token) && typeof (value as Session).projectId === 'string'
export function useMcpConnection(workspace: McpWorkspace, project: { id: string; name: string; canvasId: string }) {
  const desktop = isDesktopApp()
  const native = useNativeMcp(desktop, workspace, project)
  const source = useRef(workspace); source.current = workspace
  const [ticket, setTicket] = useState<McpTicket | undefined>(() => parseMcpTicket(window.location.hash))
  const [open, setOpen] = useState(() => !!parseMcpTicket(window.location.hash))
  const [authorizationOpen, setAuthorizationOpen] = useState(() => !!parseMcpTicket(window.location.hash))
  const [session, setSession] = useState<Session | null>(() => {
    try { const saved: unknown = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null'); return sessionValid(saved) ? saved : null } catch { return null }
  })
  const [status, setStatus] = useState('未连接'), [error, setError] = useState(''), [busy, setBusy] = useState(false), [activities, setActivities] = useState<string[]>([])
  const [hasConnectionHistory, setHasConnectionHistory] = useState(() => !!session)
  const active = useRef<AbortController | null>(null)
  useEffect(() => { if (session) setHasConnectionHistory(true) }, [session])
  useEffect(() => {
    if (desktop) return
    const read = () => {
      const next = parseMcpTicket(location.hash)
      if (next) { setTicket(next); setError(''); setOpen(true); setAuthorizationOpen(true); history.replaceState(null, '', `${location.pathname}${location.search}`) }
    }
    read(); window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [])
  const receiveLink = (value: string) => {
    const next = parseMcpConnectionLink(value, window.location.origin)
    if (busy) throw new Error('正在连接，请等待当前请求完成后再使用新链接。')
    setTicket(next); setError(''); setOpen(true); setAuthorizationOpen(true)
  }
  useEffect(() => {
    if (desktop) return
    if (!session) { setStatus('未连接'); return }
    const controller = new AbortController(); active.current = controller
    const adapter = createMcpWorkspace(() => ({ ...source.current, activity: message => { source.current.activity(message); setActivities(current => [message, ...current].slice(0, 8)) } }), { ...session, isActive: () => !controller.signal.aborted })
    const request = async (path: string, body?: unknown) => {
      const response = await fetch(`http://127.0.0.1:${session.port}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${session.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]) })
      if (response.status === 401) { sessionStorage.removeItem(SESSION_KEY); setSession(null); throw new Error('连接已失效，请在 MCP 客户端中重新获取连接链接') }
      if (!response.ok) throw new Error(`连接请求失败（${response.status}）`)
      return response.json()
    }
    const pause = (ms: number) => new Promise<void>(resolve => { const done = () => { clearTimeout(timer); controller.signal.removeEventListener('abort', done); resolve() }; const timer = setTimeout(done, ms); controller.signal.addEventListener('abort', done, { once: true }) })
    const run = async () => {
      let failures = 0
      while (!controller.signal.aborted) {
        try {
          const data = await request('/poll') as { commands: McpCommand[] }
          setStatus('已连接'); setError(''); failures = 0
          for (const command of data.commands ?? []) {
            if (controller.signal.aborted) break
            let reply: { id: string; result?: unknown; error?: string }
            try { reply = { id: command.id, result: await adapter.handle(command) } }
            catch (error) { reply = { id: command.id, error: error instanceof Error ? error.message : '网页操作失败' } }
            // Retrying a reply never executes the original operation again.
            for (let attempt = 0; attempt < 3 && !controller.signal.aborted; attempt++) {
              try { await request('/reply', reply); break } catch { if (attempt === 2) throw new Error('结果回传中断，可在 MCP 客户端查询原操作'); await pause(500) }
            }
          }
        } catch (error) {
          if (controller.signal.aborted) break
          setStatus('等待重连'); setError(error instanceof Error && !/fetch/i.test(error.message) ? error.message : '无法连接 MCP 客户端。请确认 MCP 服务正在运行，并允许浏览器访问本机连接服务。')
          await pause(Math.min(5000, 500 * 2 ** Math.min(failures++, 4)))
        }
      }
    }
    setStatus('连接中'); void run()
    return () => { controller.abort(); if (active.current === controller) active.current = null }
  }, [session, createMcpWorkspace])
  const connect = async (write: boolean, generate: boolean) => {
    if (!ticket) return
    setBusy(true); setError('')
    try {
      const response = await fetch(`http://127.0.0.1:${ticket.port}/pair`, { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: ticket.code, projectId: project.id, canvasId: project.canvasId, projectName: project.name, write, generate }), signal: AbortSignal.timeout(10_000) })
      const data = await response.json() as Session & { error?: string }
      if (!response.ok) throw new Error(data.error ?? '连接失败')
      const connected = { ...data, port: ticket.port, projectName: project.name }
      if (!sessionValid(connected)) throw new Error('MCP 服务返回的连接信息无效')
      active.current?.abort(); sessionStorage.setItem(SESSION_KEY, JSON.stringify(connected)); setSession(connected); setTicket(undefined); setAuthorizationOpen(false)
      source.current.activity(`MCP 已授权连接项目“${project.name}”`)
    } catch (error) { setError(error instanceof Error && !/fetch/i.test(error.message) ? error.message : '无法连接本机 MCP 服务。请在 MCP 客户端获取新链接，并允许浏览器访问本机。') }
    finally { setBusy(false) }
  }
  const disconnect = () => {
    active.current?.abort()
    if (session) void fetch(`http://127.0.0.1:${session.port}/disconnect`, { method: 'POST', headers: { Authorization: `Bearer ${session.token}` }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(2000) }).catch(() => undefined)
    sessionStorage.removeItem(SESSION_KEY); setSession(null); setError('')
  }
  if (desktop) return { open: native.open, setOpen: native.setOpen, authorizationOpen: false, setAuthorizationOpen, receiveLink, ticket: undefined, session: native.grant ? { ...native.grant, port: 0, token: '' } : null, status: native.grant && native.clients.length ? '已连接' : native.grant ? '等待客户端' : '未授权', error: native.error, busy: native.busy, activities: native.activities, hasConnectionHistory: true, connect: native.authorize, disconnect: () => void native.disconnect(), native }
  return { open, setOpen, authorizationOpen, setAuthorizationOpen, receiveLink, ticket, session, status, error, busy, activities, hasConnectionHistory, connect, disconnect, native: undefined }
}
