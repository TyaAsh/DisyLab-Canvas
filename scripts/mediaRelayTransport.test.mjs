import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = ts.transpileModule(await readFile(new URL('./mediaRelayTransport.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { readMediaWithFallback } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
const image = { status: 200, headers: { 'content-type': 'image/png' }, body: Buffer.from('image') }

test('a listening but stuck proxy cannot block a successful direct media download', async () => {
  let proxySignal
  const result = await readMediaWithFallback(async () => {
    await new Promise(resolve => setTimeout(resolve, 20))
    return image
  }, signal => { proxySignal = signal; return new Promise(() => {}) }, { fallbackDelayMs: 1, timeoutMs: 200 })
  assert.equal(result, image)
  assert.equal(proxySignal.aborted, true)
})

test('a stalled direct body falls back to the proxy and cancels the direct request', async () => {
  let directSignal
  const result = await readMediaWithFallback(signal => { directSignal = signal; return new Promise(() => {}) }, async () => image, { fallbackDelayMs: 1, timeoutMs: 200 })
  assert.equal(result, image)
  assert.equal(directSignal.aborted, true)
})

test('fast direct downloads do not start a duplicate proxy download', async () => {
  let proxyCalls = 0
  assert.equal(await readMediaWithFallback(async () => image, async () => { proxyCalls++; return image }), image)
  assert.equal(proxyCalls, 0)
})

test('both hung transports stop at the deadline', async () => {
  await assert.rejects(readMediaWithFallback(() => new Promise(() => {}), () => new Promise(() => {}), { timeoutMs: 10, fallbackDelayMs: 1 }), /媒体下载超时/)
})

test('an HTTP failure from one path does not discard a working alternate path', async () => {
  assert.equal(await readMediaWithFallback(async () => ({ ...image, status: 403 }), async () => image, { fallbackDelayMs: 1 }), image)
})

test('redirect receipts remain available for relay host validation', async () => {
  const redirect = { status: 302, headers: { location: 'https://other.example/image.png' }, body: Buffer.alloc(0) }
  assert.equal(await readMediaWithFallback(async () => redirect, async () => image), redirect)
})
