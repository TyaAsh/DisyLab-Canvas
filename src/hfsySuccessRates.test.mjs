import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { build } from 'esbuild'

const source = await readFile(new URL('./hfsyRateData.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { parseHfsySuccessRates } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('success rates keep real zeroes and omit missing or invalid platform data', () => {
  assert.deepEqual(parseHfsySuccessRates({ success: true, data: { a: 0, b: 94.12, missing: null, invalid: 101 } }), { a: 0, b: 94.12 })
  assert.deepEqual(parseHfsySuccessRates({ success: false, data: { a: 100 } }), {})
})

test('readable video families keep each success rate tied to its exact model ID', async () => {
  const bundle = await build({ entryPoints: [new URL('./hfsyRateGroups.ts', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')], bundle: true, platform: 'node', format: 'esm', write: false })
  const { buildHfsyRateGroups, frontRateModels } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
  const models = ['sd-2.6-720', 'sd-2.6-720-nv', 'sd-2.6-1080'].map(id => ({ id, name: id, capability: 'video', enabled: true }))
  const groups = buildHfsyRateGroups(models, 'https://www.hfsyapi.cn/v1')
  const card = groups.find(group => group.brand === 'SeeDance')?.cards[0]
  assert.equal(card?.title, 'SeeDance 2.6')
  assert.equal(card?.subtitle, '720P / 1080P')
  assert.deepEqual(card?.rows.map(row => row.id), ['sd-2.6-720-nv', 'sd-2.6-720', 'sd-2.6-1080'])
  assert.notEqual(card?.rows[0].label, card?.rows[1].label)
  const duplicated = buildHfsyRateGroups([...models, ...models], 'https://www.hfsyapi.cn/v1')
  assert.deepEqual(duplicated, groups)
  const curated = buildHfsyRateGroups([
    { id: 'claude-sonnet-5', name: 'claude-sonnet-5', capability: 'text', enabled: true },
    { id: 'gemini-4-carbon', name: '我的 Gemini', capability: 'text', enabled: true },
  ], 'https://www.hfsyapi.cn/v1')
  assert.deepEqual(curated.flatMap(group => group.cards.map(item => item.title)).sort(), ['Claude Sonnet 5', '我的 Gemini'].sort())
  assert.equal(curated.flatMap(group => group.cards.flatMap(item => item.rows)).find(item => item.id === 'gemini-4-carbon')?.id, 'gemini-4-carbon')
  const image = buildHfsyRateGroups(['seedream-5.5-1.5k', 'seedream-5.5-2k'].map(id => ({ id, name: id, capability: 'image', enabled: true })), 'https://www.hfsyapi.cn/v1')
  assert.equal(image[0].cards[0].title, 'Seedream 5.5')
  assert.deepEqual(image[0].cards[0].rows.map(row => row.id), ['seedream-5.5-1.5k', 'seedream-5.5-2k'])
  const front = frontRateModels([
    { id: 'sd-2.6-720', name: 'sd-2.6-720', capability: 'video', enabled: true },
    { id: 'sd-2-mini-480', name: 'sd-2-mini-480', capability: 'video', enabled: true },
    { id: 'video-upscale', name: 'video-upscale', capability: 'video', enabled: true },
  ], 'https://www.hfsyapi.cn/v1', 'video')
  assert.deepEqual(front.map(model => model.id), ['sd-2.6-720', 'video-upscale'])
  assert.equal(buildHfsyRateGroups(front, 'https://www.hfsyapi.cn/v1').find(group => group.brand === '视频工具')?.cards[0].title, '视频超分')
})
