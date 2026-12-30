export type McpTicket = { port: number; code: string }

export function createMcpConnectionMessage(pageOrigin: string): string {
  const appUrl = `${new URL(pageOrigin).origin}/`
  return `请调用 disylab_connect，参数为 ${JSON.stringify({ app_url: appUrl })}，给我当前页面的 DisyLab 连接链接；先不要生成。`
}

export function parseMcpTicket(hash: string): McpTicket | undefined {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('disylab-mcp')
  if (!value || value.length > 800) return
  try {
    const ticket = JSON.parse(atob(value.replace(/-/g, '+').replace(/_/g, '/'))) as McpTicket
    if (Number.isInteger(ticket.port) && ticket.port > 0 && ticket.port < 65536 && /^[\w-]{43}$/.test(ticket.code)) return { port: ticket.port, code: ticket.code }
  } catch { /* not a valid one-time pairing link */ }
}

export function parseMcpConnectionLink(value: string, pageOrigin: string): McpTicket {
  let url: URL
  try { url = new URL(value.trim()) }
  catch { throw new Error('请粘贴 AI 助手返回的完整连接链接。') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('连接链接格式不正确，请重新复制完整链接。')
  if (url.origin !== pageOrigin) throw new Error(`链接属于 ${url.origin}，当前页面是 ${pageOrigin}。请让 AI 助手为当前页面地址获取新链接，避免连到其他站点的项目。`)
  const ticket = parseMcpTicket(url.hash)
  if (!ticket) throw new Error('链接中没有有效的连接信息，请让 AI 助手重新获取连接链接。')
  return ticket
}
