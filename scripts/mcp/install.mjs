import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const args = ['mcp', 'add', 'disylab', '--', process.execPath, path.join(workspace, 'scripts/mcp/server.mjs'), '--workspace', workspace, '--exports-dir', path.join(workspace, 'artifacts/disylab-mcp')]
// Invoke the official npm CLI entry directly on Windows, avoiding shell-built
// commands and escaping issues with workspace paths containing spaces.
const entry = (process.env.PATH ?? '').split(path.delimiter).map(directory => path.join(directory, 'node_modules/@openai/codex/bin/codex.js')).find(file => existsSync(file))
const executable = entry ? process.execPath : 'codex'
const result = spawnSync(executable, entry ? [entry, ...args] : args, { stdio: 'inherit', windowsHide: true, shell: false })
if (result.error) { console.error('无法启动 Codex CLI。请先安装官方 Codex CLI，再运行 npm run mcp:install。'); process.exitCode = 1 }
else if (result.status !== 0) process.exitCode = result.status ?? 1
else console.error('DisyLab MCP 已添加。请从当前 DisyLab 网页的设置 → MCP 连接复制连接指令，在 Codex 新建对话发送，再打开返回链接完成项目授权。')
