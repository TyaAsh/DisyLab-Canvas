import { readFile, writeFile } from 'node:fs/promises'

// Read-only upstream requests; never requires or writes an API key.
const args = process.argv.slice(2)
const option = name => args[args.indexOf(name) + 1]
const date = args.includes('--date') ? option('--date') : new Date().toISOString().slice(0, 10)
async function load(flag, path) {
  if (args.includes(flag)) return JSON.parse(await readFile(option(flag), 'utf8'))
  const response = await fetch(path.startsWith('https:') ? path : `https://www.hfsyapi.cn${path}`, { signal: AbortSignal.timeout(120_000), ...(path.startsWith('https://disylab.pages.dev/') ? { headers: { 'X-DisyLab-HFSY-Base': 'https://www.hfsyapi.cn/v1' } } : {}) })
  if (!response.ok) throw new Error(`HFSY ${path}: HTTP ${response.status}`)
  return response.json()
}
async function loadPricing() {
  if (args.includes('--pricing')) return load('--pricing', '/api/pricing')
  const sources = await Promise.allSettled([
    load('--pricing', '/api/pricing'),
    load('--relay-pricing', 'https://disylab.pages.dev/hfsy/__root__/api/pricing'),
  ])
  const catalogs = sources.flatMap(result => result.status === 'fulfilled' && result.value.success === true && Array.isArray(result.value.data) ? [result.value] : [])
  if (!catalogs.length) throw new Error('HFSY public pricing unavailable; existing snapshot kept')
  // Same official endpoint, two network regions. Primary wins on duplicates.
  return { success: true, data: [...new Map(catalogs.reverse().flatMap(catalog => catalog.data).map(row => [row.model_name.toLowerCase(), row])).values()] }
}
const [pricing, docs] = await Promise.all([loadPricing(), load('--docs', '/api/docs')])
if (pricing.success !== true || !pricing.data?.length || docs.success !== true || !Object.keys(docs.data?.models ?? {}).length) throw new Error('Incomplete HFSY response; existing files kept')
const excluded = id => /^doubao-seedance-2\.(?:0(?:-fast|-mini)?|5)$/i.test(id)
const rows = pricing.data.filter(row => !excluded(row.model_name)).sort((a, b) => a.model_name.localeCompare(b.model_name, 'en'))
const metadata = {}
// The pricing page is not a complete image catalogue. Some documented image
// entries omit category/enabled, so recognize the published endpoint as well.
const imageDocs = Object.entries(docs.data.models).filter(([id, doc]) =>
  doc.enabled !== false && doc.endpoint === '/v1/image/create'
  && /^(?:gpt-image-2(?:\.[56](?:-(?:flare|sunburst))?|pro(?:-4k)?)?|nano-banana-(?:2(?:\.1)?|3(?:-8k)?|pro)|seedream-(?:5\.0-pro|5\.5(?:-(?:1\.5k|2k|3k))?)|gemini-3(?:\.1-flash|-pro)-image-preview|mj_(?:imagine|blend))$/i.test(id))
for (const row of rows) {
  let constraints = {}
  try {
    const parsed = typeof row.constraints === 'string' ? JSON.parse(row.constraints) : row.constraints
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) constraints = parsed
  } catch { /* optional */ }
  const number = key => constraints[key] !== undefined && Number.isFinite(Number(constraints[key])) && Number(constraints[key]) >= 0 ? Number(constraints[key]) : undefined
  const limits = {
    images: number('image_upload_limit'), videos: number('video_upload_limit'), audios: number('audio_upload_limit'),
    prompt: number('prompt_max_length'), maxImageBytes: number('image_upload_total_max_size'), maxAssets: number('total_upload_limit'),
    ratios: constraints.aspect_ratio_options, resolutions: constraints.video_resolution_options ?? constraints.image_output_resolution_options,
  }
  // Duration tables can contain upstream typos (2.0-mini currently ends in 1).
  // Keep the reviewed request validator authoritative instead of copying them.
  metadata[row.model_name.toLowerCase()] = {
    ...(row.description ? { description: row.description.slice(0, 2000) } : {}),
    sourceUrl: `https://www.hfsyapi.cn/pricing/model?name=${encodeURIComponent(row.model_name)}`,
    fetchedAt: `${date}T00:00:00Z`,
    ...(row.quota_type === 1 && Number.isFinite(row.model_price) ? { price: { amount: row.model_price, currency: 'CNY', unit: row.price_per_second_display === true ? 'second' : 'request' } } : {}),
    ...(Object.values(limits).some(value => value !== undefined) ? { limits } : {}),
  }
}
// Documentation establishes support, but never invents a missing price. Keep
// every supported image ID for future live pricing, and publish priced media only.
for (const [id, value] of Object.entries(metadata)) {
  const doc = docs.data.models[id] ?? Object.entries(docs.data.models).find(([key]) => key.toLowerCase() === id)?.[1]
  if ((doc?.category === 'video' || doc?.endpoint === '/v1/image/create' || /^sd-|^happywan-|^wan-|^kling-|^video-/.test(id)) && !value.price) delete metadata[id]
}
const models = {}
const names = ['ratio', 'orientation', 'duration', 'resolution', 'size', 'reference_images', 'images', 'image', 'videos', 'audios', 'start_image_url', 'end_image_url']
for (const [id, doc] of Object.entries(docs.data.models).sort(([a], [b]) => a.localeCompare(b, 'en'))) {
  const kind = imageDocs.some(([imageId]) => imageId === id) ? 'image' : doc.category
  if (excluded(id) || doc.enabled === false || !['image', 'video', 'audio'].includes(kind)) continue
  const parameters = (doc.requestParams ?? []).filter(p => names.includes(p.name) || /content\[\].(?:image|video|audio)_url/.test(p.name)).map(({ name, description }) => ({ name, description }))
  models[id.toLowerCase()] = { kind, parameters, notes: doc.errorTips ?? [] }
}
// The final model's generic parameter table is stale; its dedicated workflow
// tab explicitly forbids prompt, ratio, mode and reference material fields.
if (models['sd-2.5-1080-final']) models['sd-2.5-1080-final'] = {
  kind: 'video', parameters: [
    { name: 'draft_task_id', description: '使用已完成样片查询结果中的 data.draft_task_id；不能用样片查询编号或视频地址替代。' },
    { name: 'duration', description: '跟随样片查询结果中的 data.duration，不能修改时长。' },
    { name: 'resolution', description: '固定 1080p；沿用样片的提示词、比例与素材。' },
  ], notes: ['先用 sd-2.5-480-draft 生成样片；有效期以 data.draft_expires_at 为准。', '每次转正片均创建独立付费任务；取回已有正片只查询原任务。'],
}
const catalogPath = new URL('../src/modelCatalog.ts', import.meta.url)
const source = await readFile(catalogPath, 'utf8')
const region = `// BEGIN HFSY PUBLIC SNAPSHOT — generated by scripts/sync-hfsy-catalog.mjs\nexport const HFSY_PUBLIC_CATALOG_CHECKED_AT = '${date}T00:00:00Z'\nconst HFSY_DOCUMENTED_IMAGE_IDS = new Set(${JSON.stringify(imageDocs.map(([id]) => id.toLowerCase()).sort())})\nconst HFSY_PUBLIC_METADATA: Record<string, ModelMetadata> = {\n${Object.entries(metadata).sort(([a], [b]) => a.localeCompare(b, 'en')).map(([id, value]) => `  ${JSON.stringify(id)}: ${JSON.stringify(value)},`).join('\n')}\n}\n// END HFSY PUBLIC SNAPSHOT`
if (!source.includes('// BEGIN HFSY PUBLIC SNAPSHOT')) throw new Error('Snapshot marker missing; existing files kept')
await writeFile(catalogPath, source.replace(/\/\/ BEGIN HFSY PUBLIC SNAPSHOT[^]*?\/\/ END HFSY PUBLIC SNAPSHOT/, region))
await writeFile(new URL('../src/hfsyModelSpecs.json', import.meta.url), JSON.stringify({ checkedAt: date, models }, null, 2) + '\n')
console.log(`HFSY ${date}: ${Object.keys(metadata).length} models (${imageDocs.length} documented images), ${Object.keys(models).length} media specifications updated`)
