import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { createClientConfig, installClientConfig, clientConfigFile } from './client-config.mjs'

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const config = createClientConfig(workspace)
if (process.argv.includes('--install-workbuddy') || process.argv.includes('--install-cursor') || process.argv.includes('--install-grok')) {
  const cursor = process.argv.includes('--install-cursor') || process.argv.includes('--install-grok')
  const file = clientConfigFile(cursor ? 'grok-build' : 'workbuddy', os.homedir())
  try {
    const result = await installClientConfig(file, config)
    console.log(result.changed ? '已添加 DisyLab，保留其他 MCP 连接器。' : 'DisyLab 已配置，无需更改。')
    console.log(`配置位置：${file}`)
    if (result.backup) console.log(`原配置备份：${result.backup}`)
    console.log(cursor ? '在 Grok Build 的 MCP 设置中启用或重新连接 disylab。在新对话发送“连接 DisyLab”，打开返回的网页链接授权项目。' : '打开 WorkBuddy → 连接器 → 自定义连接器，启用或重新连接 disylab。在新对话发送“连接 DisyLab”，打开返回的网页链接授权项目。')
  } catch (error) { console.error(`配置未安装：${error.message}`); process.exitCode = 1 }
} else console.log(JSON.stringify(config, null, 2))
