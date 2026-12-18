import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createClientConfig, installClientConfig, clientConfigFile } from './client-config.mjs'

test('Cursor and WorkBuddy use distinct documented global config locations',()=>{
 const home=path.resolve('test-user')
 assert.equal(clientConfigFile('cursor',home),path.join(home,'.cursor','mcp.json'))
 assert.equal(clientConfigFile('workbuddy',home),path.join(home,'.workbuddy','mcp.json'))
 assert.throws(()=>clientConfigFile('other',home))
})

test('WorkBuddy config uses real paths, preserves unrelated servers and approvals, and backs up before changing', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'disylab-config-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'mcp.json')
  const original = JSON.stringify({ otherPreference: true, mcpServers: { other: { command: 'other', env: { TOKEN: 'test-value' } }, disylab: { command: 'old', disabledTools: ['disylab_start_generation'] } } })
  await writeFile(file, original)
  const config = createClientConfig(path.join(directory, 'repo with spaces'))
  const result = await installClientConfig(file, config)
  assert.equal(await readFile(result.backup, 'utf8'), original)
  const saved = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(saved.mcpServers.other.env.TOKEN, 'test-value')
  assert.equal(saved.otherPreference, true)
  assert.deepEqual(saved.mcpServers.disylab.disabledTools, ['disylab_start_generation'])
  assert.equal(saved.mcpServers.disylab.command, process.execPath)
  assert.equal(saved.mcpServers.disylab.args[2], path.join(directory, 'repo with spaces'))
  assert.equal((await installClientConfig(file, config)).changed, false)
  assert.equal((await readdir(directory)).length, 2)
})

test('invalid existing configs are never overwritten; a new config can be installed', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'disylab-config-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'mcp.json'), config = createClientConfig(directory)
  for (const invalid of ['broken json', '{"mcpServers":[]}', 'null']) {
    await writeFile(file, invalid)
    await assert.rejects(installClientConfig(file, config))
    assert.equal(await readFile(file, 'utf8'), invalid)
  }
  const fresh = path.join(directory, 'new/mcp.json')
  await installClientConfig(fresh, config)
  assert.deepEqual(JSON.parse(await readFile(fresh, 'utf8')), config)
})
