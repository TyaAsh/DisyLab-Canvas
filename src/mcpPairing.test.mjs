import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const code = ts.transpileModule(await readFile(new URL('./mcpPairing.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { createMcpConnectionMessage, parseMcpTicket, parseMcpConnectionLink } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
const ticket = { port: 45678, code: 'a'.repeat(43) }
const fragment = value => '#disylab-mcp=' + Buffer.from(JSON.stringify(value)).toString('base64url')

test('copied connection instructions carry the exact current site for online and local pages', () => {
  for (const origin of ['https://disylab.pages.dev', 'http://127.0.0.1:1420', 'http://localhost:1420', 'http://127.0.0.1:1421']) {
    const message = createMcpConnectionMessage(origin)
    const args = JSON.parse(message.match(/\{[^}]+\}/)[0])
    assert.deepEqual(args, { app_url: origin + '/' })
    assert.ok(message.includes('先不要生成'))
    assert.ok(!message.includes('disylab-mcp='))
  }
})

test('a full link pasted into another browser at the same origin yields the original ticket', () => {
  const origin = 'http://127.0.0.1:1420'
  assert.deepEqual(parseMcpConnectionLink(`  ${origin}/${fragment(ticket)}  `, origin), ticket)
  assert.deepEqual(parseMcpConnectionLink(`https://disylab.pages.dev/?release=example${fragment(ticket)}`, 'https://disylab.pages.dev'), ticket)
})

test('wrong sites and localhost aliases fail with useful instructions without exposing the pairing code', () => {
  for (const origin of ['https://disylab.pages.dev', 'http://localhost:1420', 'http://127.0.0.1:1421']) {
    assert.throws(() => parseMcpConnectionLink(origin + '/' + fragment(ticket), 'http://127.0.0.1:1420'), error => error.message.includes('当前页面') && !error.message.includes(ticket.code))
  }
})

test('invalid links, credentials and malformed fragments never yield an authorization ticket', () => {
  for (const link of ['', 'not a url', 'javascript:alert(1)', 'file:///tmp/disylab', `http://user:password@127.0.0.1:1420/${fragment(ticket)}`, 'http://127.0.0.1:1420/']) {
    assert.throws(() => parseMcpConnectionLink(link, 'http://127.0.0.1:1420'))
  }
  for (const value of [null, {}, { ...ticket, port: 0 }, { ...ticket, port: 65536 }, { ...ticket, code: 'short' }]) assert.equal(parseMcpTicket(fragment(value)), undefined)
  assert.equal(parseMcpTicket('#disylab-mcp=' + 'a'.repeat(801)), undefined)
})
