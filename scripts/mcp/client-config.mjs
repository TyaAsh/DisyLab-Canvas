import { readFile, writeFile, mkdir, copyFile, rename, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

export function clientConfigFile(client, home) {
  if (!['workbuddy', 'cursor', 'grok-build'].includes(client)) throw new Error('不支持的 JSON MCP 客户端')
  return path.join(home, client === 'workbuddy' ? '.workbuddy' : '.cursor', 'mcp.json')
}

export function createClientConfig(workspace, node = process.execPath) {
  const root = path.resolve(workspace)
  return { mcpServers: { disylab: { type: 'stdio', command: node, args: [path.join(root, 'scripts/mcp/server.mjs'), '--workspace', root, '--exports-dir', path.join(root, 'artifacts/disylab-mcp')] } } }
}

export async function installClientConfig(file, config) {
  let original
  try { original = await readFile(file, 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }
  let current
  try { current = original === undefined ? {} : JSON.parse(original.replace(/^\uFEFF/, '')) }
  catch { throw new Error('原 MCP 配置不是有效 JSON，未修改。请在客户端修复配置后重试。') }
  if (!current || typeof current !== 'object' || Array.isArray(current) || (current.mcpServers !== undefined && (!current.mcpServers || typeof current.mcpServers !== 'object' || Array.isArray(current.mcpServers)))) throw new Error('原 MCP 配置结构无效，未修改。请在客户端修复配置后重试。')
  const previous = current.mcpServers?.disylab
  // Preserve per-tool approvals, timeouts and other user preferences on update.
  const desired = { ...previous, ...config.mcpServers.disylab }
  if (previous && JSON.stringify(previous) === JSON.stringify(desired)) return { changed: false }
  current.mcpServers = { ...current.mcpServers, disylab: desired }
  const output = JSON.stringify(current, null, 2) + '\n'
  await mkdir(path.dirname(file), { recursive: true })
  const backup = original === undefined ? undefined : `${file}.disylab-${Date.now()}-${randomUUID()}.bak`
  // Back up existing credentials in the same private directory; never print them.
  if (backup) { await copyFile(file, backup, constants.COPYFILE_EXCL); }
  const temporary = `${file}.disylab-${randomUUID()}.tmp`
  try {
    await writeFile(temporary, output, { flag: 'wx', mode: 0o600 })
    const latest = await readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return undefined; throw error })
    if (latest !== original) throw new Error('配置文件在安装期间发生变化，未覆盖；请重试。')
    await rename(temporary, file)
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error }) }
  return { changed: true, backup }
}
