export type McpNode = { id: string; type?: string; position: { x: number; y: number }; style?: Record<string, unknown>; data: Record<string, unknown> }
export type McpEdge = { id: string; source: string; target: string; type?: string; data?: Record<string, unknown> }
export type McpGraph = { projectId: string; canvasId: string; name: string; nodes: McpNode[]; edges: McpEdge[] }
export type McpModel = { connection_id: string; model_id: string; name: string; provider: string; capability: string; price?: unknown }
export type McpGrant = { projectId: string; write: boolean; generate: boolean; isActive?: () => boolean }
export type McpCommand = { id: string; command: string; projectId: string; args: Record<string, unknown>; expiresAt: number }
export type McpTask = { task_id: string; projectId: string; canvasId: string; nodeId: string; state: 'running' | 'completed' | 'failed' | 'stopped' | 'interrupted'; createdAt: string; error?: string }
export type McpWorkspace = {
  getGraph: (canvasId?: string) => Promise<McpGraph>
  commitGraph: (graph: McpGraph, expectedRevision: string) => Promise<void>
  listCanvases: (projectId: string) => Promise<{ id: string; name: string }[]>
  models: () => McpModel[]
  generate: (nodeId: string, canvasId: string) => Promise<void>
  cancel: (nodeId: string, canvasId: string) => void
  isBusy: (nodeId: string) => boolean
  readMedia: (node: McpNode, canvasId: string) => Promise<{ blob: Blob; name: string }>
  saveMedia: (blob: Blob, name: string) => Promise<string>
  storage: Pick<Storage, 'getItem' | 'setItem'>
  activity: (message: string) => void
}
const STORE = 'disylab.mcp.operations.v1'
const valueString = (value: unknown) => typeof value === 'string' ? value : ''
/** Fill absent geometry, and restore only display URLs belonging to the same saved media. */
export function presentMcpNode(node: McpNode, live?: McpNode, urls?: ReadonlyMap<string, string>): McpNode {
  const kind = node.data.kind
  let next = node
  if (['text', 'image', 'upload', 'video', 'audio'].includes(String(kind)) && !(Number(node.style?.width) > 0 && Number(node.style?.height) > 0)) {
    const video = kind === 'video' || kind === 'audio'
    const parts = valueString(video ? node.data.videoAspectRatio : node.data.imageAspectRatio).split(':').map(Number)
    const ratio = parts.length === 2 && parts.every(n => Number.isFinite(n) && n > 0) ? parts[0] / parts[1] : video ? 16 / 9 : 1
    let width = Math.sqrt((video ? 384 * 216 : 260 * 260) * ratio), height = width / ratio
    const scale = Math.min(width, height) < (video ? 216 : 180) ? (video ? 216 : 180) / Math.min(width, height) : 1
    width *= scale; height *= scale
    const clamp = Math.min(1, (video ? 480 : 420) / Math.max(width, height))
    const defaults = kind === 'text' ? { width: 275, height: 126 } : { width: Math.round(width * clamp), height: Math.round(height * clamp) }
    next = { ...node, style: { ...node.style, width: Number(node.style?.width) > 0 ? node.style!.width : defaults.width, height: Number(node.style?.height) > 0 ? node.style!.height : defaults.height } }
  }
  const data = { ...next.data }
  let changed = false
  for (const [mediaKey, urlKey] of [['imageMediaId', 'imageUrl'], ['videoMediaId', 'videoUrl'], ['referenceImageMediaId', 'referenceImageUrl'], ['videoReferenceImageMediaId', 'videoReferenceImageUrl'], ['videoFirstFrameMediaId', 'videoFirstFrameUrl'], ['videoLastFrameMediaId', 'videoLastFrameUrl']]) {
    const mediaId = valueString(data[mediaKey])
    const url = mediaId && (urls?.get(mediaId) || (live?.data[mediaKey] === mediaId ? live.data[urlKey] : undefined))
    if (url && url !== data[urlKey]) { data[urlKey] = url; changed = true }
  }
  for (const key of ['referenceImages', 'imageVariants']) {
    if (!Array.isArray(data[key])) continue
    data[key] = (data[key] as Record<string, unknown>[]).map(item => {
      const mediaId = valueString(item.mediaId)
      const previous = Array.isArray(live?.data[key]) ? (live.data[key] as Record<string, unknown>[]).find(row => row.mediaId === mediaId) : undefined
      const url = mediaId && (urls?.get(mediaId) || previous?.url)
      if (!url || url === item.url) return item
      changed = true; return { ...item, url }
    })
  }
  return changed ? { ...next, data } : next
}
function fail(message: string): never { throw new Error(message) }
const requiredId = (value: unknown) => typeof value === 'string' && /^[\w.:-]{1,160}$/.test(value) ? value : fail('编号格式无效')
const safeError = (message: unknown) => valueString(message).replace(/\bsk-[\w-]{12,}/g, '[密钥已隐藏]').replace(/Bearer\s+\S+/gi, 'Bearer [隐藏]').slice(0, 1200)
const outputFingerprint = (node: McpNode) => JSON.stringify([node.data.imageMediaId, node.data.videoMediaId, node.data.audio && (node.data.audio as Record<string, unknown>).mediaId, ...['imageVariants','videoVariants','textVersions'].map(key => Array.isArray(node.data[key]) ? (node.data[key] as Record<string, unknown>[]).map(item => [item.id, item.mediaId]) : [])])
export function mcpPublicNode(node: McpNode, full = false) {
  const data = node.data, body = valueString(data.body), audio = data.audio as Record<string, unknown> | undefined
  const prompt = valueString(data.promptText) || body
  return { id: node.id, kind: data.kind, title: valueString(data.title), body: full ? body : body.slice(0, 16000), prompt: full ? prompt : prompt.slice(0, 16000), body_truncated: !full && (body.length > 16000 || prompt.length > 16000), position: node.position, size: { width: node.style?.width, height: node.style?.height }, status: valueString(data.status), has_asset: !!(data.imageMediaId || data.imageUrl || data.videoMediaId || data.videoUrl || audio?.mediaId),
    parameters: { connection_id: data.imageModelConnectionId ?? data.videoModelConnectionId, model_id: data.imageModelId ?? data.videoModelId, audio_model_key: audio?.modelKey, aspect_ratio: data.imageAspectRatio ?? data.videoAspectRatio, resolution: data.imageResolution ?? data.videoResolution, seconds: data.videoDuration, count: data.imageGenerationCount ?? data.videoGenerateCount, mode: data.videoGenerationMethod },
  }
}
export function mcpRevision(graph: McpGraph) {
  // Include saved task receipts and all other persistent data, not just what
  // the assistant can see. Otherwise an edit could overwrite a newly accepted
  // paid task on a different node. Ignore only regenerated local display URLs.
  const source = JSON.stringify({ nodes: graph.nodes.map(node => ({ id: node.id, type: node.type, position: node.position, style: (node as McpNode & { style?: unknown }).style, parentId: (node as McpNode & { parentId?: string }).parentId, data: node.data })), edges: graph.edges }, function(this: Record<string, unknown>, key: string, value: unknown) {
    if (key === 'imageUrl' && this.imageMediaId || key === 'videoUrl' && this.videoMediaId || key === 'url' && this.mediaId) return undefined
    if (key === 'referenceImageUrl' && this.referenceImageMediaId || key === 'videoReferenceImageUrl' && this.videoReferenceImageMediaId || key === 'videoFirstFrameUrl' && this.videoFirstFrameMediaId || key === 'videoLastFrameUrl' && this.videoLastFrameMediaId) return undefined
    return value
  })
  let a = 2166136261, b = 5381
  for (let i = 0; i < source.length; i++) { a = Math.imul(a ^ source.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ source.charCodeAt(i) }
  return `${graph.canvasId}:${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}:${source.length}`
}
function publicGraph(graph: McpGraph, offset = 0) {
  return { project_id: graph.projectId, canvas_id: graph.canvasId, name: graph.name, revision: mcpRevision(graph), nodes: graph.nodes.slice(offset, offset + 200).map(node => mcpPublicNode(node)), nodes_truncated: offset > 0 || graph.nodes.length > offset + 200, node_offset: offset, next_node_offset: graph.nodes.length > offset + 200 ? offset + 200 : undefined, total_nodes: graph.nodes.length, edges: graph.edges.map(({ id, source, target }) => ({ id, source, target })) }
}
export async function blobBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}

/** All access is projected through this adapter; connection records never cross it. */
export function createMcpWorkspace(getWorkspace: () => McpWorkspace, grant: McpGrant) {
  const records = new Map<string, { result?: unknown; task?: McpTask; fingerprint?: string }>()
  const running = new Set<string>()
  const prefix = `${encodeURIComponent(grant.projectId)}:`
  const nodeBusy = (nodeId: string) => getWorkspace().isBusy(nodeId) || [...records.values()].some(record => record.task?.nodeId === nodeId && record.task.state === 'running' && running.has(record.task.task_id))
  const assertActive = () => { if (grant.isActive && !grant.isActive()) fail('项目授权已撤销') }
  try {
    const saved: unknown = JSON.parse(getWorkspace().storage.getItem(STORE) ?? '[]')
    if (Array.isArray(saved)) for (const row of saved.slice(-200)) if (Array.isArray(row) && typeof row[0] === 'string' && row[0].startsWith(prefix) && row[1] && typeof row[1] === 'object') records.set(row[0], row[1])
  } catch { /* invalid local receipts are ignored */ }
  const persist = () => {
    let existing: unknown = []
    try { existing = JSON.parse(getWorkspace().storage.getItem(STORE) ?? '[]') } catch { /* replace malformed receipts */ }
    const other = Array.isArray(existing) ? existing.filter(row => Array.isArray(row) && typeof row[0] === 'string' && !row[0].startsWith(prefix)) : []
    getWorkspace().storage.setItem(STORE, JSON.stringify([...other, ...records].slice(-200)))
  }
  const graphFor = async (canvasId?: unknown) => {
    const graph = await getWorkspace().getGraph(canvasId === undefined ? undefined : requiredId(canvasId))
    if (graph.projectId !== grant.projectId) fail('请切回已授权的项目，或重新连接当前项目')
    return graph
  }
  const nodeFor = (graph: McpGraph, nodeId: unknown) => graph.nodes.find(node => node.id === requiredId(nodeId)) ?? fail('节点不存在或不属于此画布')
  const operationKey = (kind: string, args: Record<string, unknown>) => {
    const id = requiredId(args.operation_id)
    if (id.length < 8 || id.length > 128) fail('operation_id 需要 8–128 个字符')
    return `${prefix}${kind}:${encodeURIComponent(id)}`
  }
  function patchNode(node: McpNode, input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('节点参数格式无效')
    const patch = input as Record<string, unknown>, data = { ...node.data }, kind = valueString(data.kind), allowed = new Set(['title','body','prompt','connection_id','model_id','aspect_ratio','resolution','seconds','count','mode'])
    if (Object.keys(patch).some(key => !allowed.has(key))) fail('包含不允许修改的节点字段')
    for (const key of ['title','body']) if (patch[key] !== undefined) {
      if (typeof patch[key] !== 'string' || patch[key].length > (key === 'title' ? 200 : 100000)) fail('节点文字过长或格式无效')
      data[key] = patch[key]; if (key === 'body' && kind !== 'text') data.promptText = undefined
    }
    if (patch.prompt !== undefined) {
      if (typeof patch.prompt !== 'string' || patch.prompt.length > 100000) fail('提示词过长或格式无效')
      if (kind === 'text') data.promptText = patch.prompt
      else { data.body = patch.prompt; data.promptText = undefined }
    }
    if (patch.connection_id !== undefined || patch.model_id !== undefined) {
      if (kind === 'text') fail('文本节点使用网页当前选择的对话模型；图片、视频和音频支持按节点选择模型')
      const model = getWorkspace().models().find(model => model.connection_id === patch.connection_id && model.model_id === patch.model_id && model.capability === kind)
      if (!model) fail('所选模型未连接、未启用或能力与节点不匹配')
      if (kind === 'audio') data.audio = { ...(data.audio as object ?? {}), modelKey: `${model.connection_id}::${model.model_id}` }
      else { data[`${kind}ModelConnectionId`] = model.connection_id; data[`${kind}ModelId`] = model.model_id; data[`${kind}ModelName`] = model.name }
    }
    if (patch.aspect_ratio !== undefined) {
      if (typeof patch.aspect_ratio !== 'string' || !/^(?:auto|adaptive|\d+(?:\.\d+)?:\d+(?:\.\d+)?)$/.test(patch.aspect_ratio)) fail('画幅格式无效')
      if (!['image','video'].includes(kind)) fail('只有图片和视频节点支持画幅参数')
      data[`${kind}AspectRatio`] = patch.aspect_ratio
    }
    if (patch.resolution !== undefined) {
      if (!['480p','720p','768p','1080p','2k','4k','1K','1.5K','2K','3K','4K','8K'].includes(valueString(patch.resolution)) || !['image','video'].includes(kind)) fail('清晰度参数无效')
      data[`${kind}Resolution`] = patch.resolution
    }
    if (patch.seconds !== undefined) { if (kind !== 'video' || !Number.isInteger(patch.seconds) || Number(patch.seconds) < 1 || Number(patch.seconds) > 120) fail('视频时长须为 1–120 秒整数'); data.videoDuration = patch.seconds }
    if (patch.count !== undefined) { if (!['image','video'].includes(kind) || !Number.isInteger(patch.count) || Number(patch.count) < 1 || Number(patch.count) > 4) fail('生成数量须为 1–4'); data[kind === 'image' ? 'imageGenerationCount' : 'videoGenerateCount'] = patch.count }
    if (patch.mode !== undefined) { if (kind !== 'video' || !['text','image','frames','reference','omni','edit'].includes(valueString(patch.mode))) fail('视频模式无效'); data.videoGenerationMethod = patch.mode }
    return presentMcpNode({ ...node, data })
  }
  let mutation = Promise.resolve<unknown>(undefined)
  const dispatch = async ({ command, args, projectId, expiresAt }: McpCommand): Promise<unknown> => {
    assertActive()
    if (projectId !== grant.projectId || Date.now() > expiresAt) fail('项目授权不匹配或指令已过期')
    const workspace = getWorkspace()
    if (['edit_canvas','import_asset'].includes(command) && !grant.write) fail('尚未授权修改画布')
    if (['start_generation','cancel_task'].includes(command) && !grant.generate) fail('尚未授权生成任务')
    if (command === 'get_context' || command === 'get_canvas') return publicGraph(await graphFor(args.canvas_id), Number.isInteger(args.node_offset) ? Math.max(0, Number(args.node_offset)) : 0)
    if (command === 'get_node') {
      const node = mcpPublicNode(nodeFor(await graphFor(args.canvas_id), args.node_id), true)
      const offset = Number.isInteger(args.offset) ? Math.max(0, Number(args.offset)) : 0, limit = Number.isInteger(args.limit) ? Math.max(1, Math.min(20000, Number(args.limit))) : 4000
      return { ...node, body: node.body.slice(offset, offset + limit), prompt: node.prompt.slice(offset, offset + limit), offset, body_length: node.body.length, prompt_length: node.prompt.length, body_truncated: offset > 0 || Math.max(node.body.length, node.prompt.length) > offset + limit, next_offset: Math.max(node.body.length, node.prompt.length) > offset + limit ? offset + limit : undefined }
    }
    if (command === 'list_canvases') { return { canvases: await workspace.listCanvases(grant.projectId) } }
    if (command === 'list_models') { await graphFor(); return { models: workspace.models() } }
    if (command === 'edit_canvas') {
      const key = operationKey(command, args), saved = records.get(key)
      if (saved) return saved.result
      const graph = await graphFor(args.canvas_id)
      if (mcpRevision(graph) !== args.expected_revision) fail('画布已变化，请重新读取最新 revision 后再修改')
      if (!Array.isArray(args.operations) || !args.operations.length || args.operations.length > 50) fail('每次需要 1–50 个画布操作')
      let next = { ...graph, nodes: [...graph.nodes], edges: [...graph.edges] }
      for (const input of args.operations) {
        const op = input as Record<string, unknown>
        if (op.op === 'create_node') {
          const id = requiredId(op.node_id)
          if (next.nodes.some(node => node.id === id) || !['text','image','video','audio'].includes(valueString(op.kind)) || ![op.x, op.y].every(value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100000)) fail('新节点编号、类型或位置无效')
          next.nodes.push(patchNode({ id, type: 'disy', position: { x: Number(op.x), y: Number(op.y) }, data: { kind: op.kind, title: op.kind === 'video' ? '视频' : op.kind === 'image' ? '图像' : op.kind === 'audio' ? '音频' : '文本', body: '', ...(op.kind === 'video' ? { videoGenerationMethod: 'text', videoDuration: 4, videoResolution: '720p', videoAspectRatio: '16:9' } : {}) } }, op.data))
        } else if (op.op === 'update_node') {
          const node = nodeFor(next, op.node_id)
          if (nodeBusy(node.id)) fail('节点正在生成或已锁定，请完成或停止任务后再修改')
          next = { ...next, nodes: next.nodes.map(item => item.id === node.id ? patchNode(item, op.data) : item) }
        } else if (op.op === 'connect_nodes') {
          const source = nodeFor(next, op.source), target = nodeFor(next, op.target)
          if (source.id === target.id || nodeBusy(target.id)) fail('不能连接自身或修改正在生成的节点参考')
          if (!next.edges.some(edge => edge.source === source.id && edge.target === target.id)) next.edges.push({ id: `mcp-edge-${crypto.randomUUID()}`, source: source.id, target: target.id, type: 'luminous', data: { referenceSelected: true } })
        } else fail('不支持的画布操作')
      }
      const current = await graphFor(args.canvas_id)
      if (mcpRevision(current) !== args.expected_revision) fail('画布在编辑期间发生变化，请重新读取')
      assertActive(); await workspace.commitGraph(next, String(args.expected_revision))
      const result = publicGraph(next); records.set(key, { result: { canvas_id: next.canvasId, revision: result.revision, reused: true } }); persist(); workspace.activity(`Codex 已更新画布：${args.operations.length} 项操作`)
      return result
    }
    if (command === 'start_generation') {
      const key = operationKey(command, args), saved = records.get(key)
      if (saved?.task) {
        if (saved.task.nodeId !== args.node_id || saved.task.canvasId !== args.canvas_id) fail('此 operation_id 已用于其他节点，不能改变原操作目标')
        return { task_id: saved.task.task_id, state: saved.task.state, reused: true }
      }
      const graph = await graphFor(args.canvas_id), node = nodeFor(graph, args.node_id)
      if (!['image','video','audio','text'].includes(valueString(node.data.kind))) fail('此节点不支持生成')
      if (nodeBusy(node.id)) fail('节点已有正在执行的任务或已锁定，请先查询或等待完成')
      if (!(valueString(node.data.promptText) || valueString(node.data.body)).trim()) fail('请先填写节点提示词')
      if (!workspace.models().some(model => model.capability === node.data.kind)) fail('请先在网页连接并启用对应模型')
      assertActive()
      const task: McpTask = { task_id: String(args.operation_id), projectId, canvasId: graph.canvasId, nodeId: node.id, state: 'running', createdAt: new Date().toISOString() }, fingerprint = outputFingerprint(node)
      records.set(key, { task, fingerprint }); persist(); running.add(task.task_id)
      workspace.activity(`Codex 开始生成：${valueString(node.data.title)}`)
      void workspace.generate(node.id, graph.canvasId).then(async () => {
        if (task.state === 'stopped') return
        const updated = nodeFor(await graphFor(graph.canvasId), node.id)
        task.state = outputFingerprint(updated) !== fingerprint ? 'completed' : 'failed'
        if (task.state === 'failed') task.error = safeError(updated.data.generationError || (updated.data.audio as Record<string, unknown> | undefined)?.error) || '本次未产生新结果，请查看网页提示；已有厂商任务请取回原任务，勿重复提交'
      }).catch(error => { if (task.state !== 'stopped') { task.state = 'failed'; task.error = safeError(error.message) } }).finally(() => { running.delete(task.task_id); persist() })
      return { task_id: task.task_id, state: task.state, node_id: node.id }
    }
    if (command === 'get_task' || command === 'cancel_task') {
      const taskId = requiredId(args.task_id), record = records.get(`${prefix}start_generation:${encodeURIComponent(taskId)}`), task = record?.task
      if (!task) fail('任务不存在或不属于此项目')
      const graph = await graphFor(task.canvasId), node = nodeFor(graph, task.nodeId)
      if (command === 'cancel_task' && task.state === 'running') { workspace.cancel(node.id, task.canvasId); task.state = 'stopped'; persist(); workspace.activity('Codex 已停止本地等待，厂商已受理的任务可能继续执行') }
      if (task.state === 'running' && !running.has(taskId) && !workspace.isBusy(node.id)) { task.state = outputFingerprint(node) !== record.fingerprint ? 'completed' : 'interrupted'; persist() }
      const pendingVideos = node.data.pendingVideoResults as { taskId?: string }[] | undefined
      return { task_id: task.task_id, state: task.state, error: task.error, node: mcpPublicNode(node, true), provider_task_id: node.data.videoTaskId ?? pendingVideos?.[0]?.taskId ?? node.data.imageTaskId, recoverable_archive: !!pendingVideos?.length, progress: node.data.videoProgress ?? (node.data.audio as Record<string, unknown> | undefined)?.progress, ...(command === 'cancel_task' ? { provider_cancelled: false } : {}) }
    }
    if (command === 'get_asset') {
      const graph = await graphFor(args.canvas_id), node = nodeFor(graph, args.node_id)
      if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
        const mediaId = valueString(node.data.kind === 'video' ? node.data.videoMediaId : node.data.kind === 'audio' ? (node.data.audio as Record<string, unknown> | undefined)?.mediaId : node.data.imageMediaId)
        if (mediaId) { workspace.activity(`MCP 已取回原生素材：${valueString(node.data.title)}`); return { nativeMediaId: mediaId, name: valueString(node.data.fileName || node.data.title) } }
      }
      const { blob, name } = await workspace.readMedia(node, graph.canvasId)
      if (!blob.size || blob.size > 64 * 1024 ** 2) fail('本次素材取回支持 0–64 MB 的文件，请在网页下载更大的文件')
      workspace.activity(`Codex 已取回素材：${name}`)
      return { data: await blobBase64(blob), mimeType: blob.type, name }
    }
    if (command === 'import_asset') {
      const key = operationKey(command, args), saved = records.get(key)
      if (saved) return saved.result
      const graph = await graphFor(args.canvas_id)
      const mimeType = valueString(args.mimeType)
      if (!/^(?:image\/(?:png|jpeg|webp|gif)|video\/(?:mp4|webm|quicktime)|audio\/(?:mpeg|wav|ogg|mp4))$/.test(mimeType) || typeof args.data !== 'string' || args.data.length > 90 * 1024 ** 2) fail('不支持的素材格式或素材过大')
      const raw = atob(args.data), bytes = Uint8Array.from(raw, char => char.charCodeAt(0)), blob = new Blob([bytes], { type: mimeType })
      if (!blob.size || blob.size > 64 * 1024 ** 2) fail('素材最多 64 MB')
      const mediaId = await workspace.saveMedia(blob, valueString(args.name).slice(0, 200)), id = `mcp-${String(args.operation_id)}`, kind = mimeType.startsWith('image/') ? 'upload' : mimeType.startsWith('video/') ? 'video' : 'audio'
      if (graph.nodes.some(node => node.id === id)) fail('导入节点编号已存在，请先读取画布确认原结果')
      const node: McpNode = { id, type: 'disy', position: { x: graph.nodes.length ? graph.nodes.at(-1)!.position.x + 340 : 0, y: graph.nodes.at(-1)?.position.y ?? 0 }, data: { kind, title: valueString(args.title || args.name).slice(0, 200), body: '', status: '已上传', fileName: valueString(args.name), ...(kind === 'upload' ? { imageMediaId: mediaId, imageSource: 'local-upload' } : kind === 'video' ? { videoMediaId: mediaId, videoSource: 'local-upload' } : { audio: { mediaId, fileName: valueString(args.name) } }) } }
      // Read again after saving the blob; never overwrite edits made during I/O.
      const current = await graphFor(args.canvas_id), next = { ...current, nodes: [...current.nodes, presentMcpNode(node)] }
      assertActive(); await workspace.commitGraph(next, mcpRevision(current))
      const result = { node_id: id, media_id: mediaId, canvas_id: current.canvasId, revision: mcpRevision(next) }
      records.set(key, { result }); persist(); workspace.activity(`Codex 已导入素材：${valueString(args.name)}`)
      return result
    }
    fail('不支持的 MCP 指令')
  }
  return { handle(command: McpCommand) {
    // Serialize mutations and generation acceptance, but allow media reads and
    // task queries while a provider is still generating.
    if (['edit_canvas','import_asset','start_generation','cancel_task'].includes(command.command)) {
      const next = mutation.then(() => dispatch(command)); mutation = next.catch(() => undefined); return next
    }
    return dispatch(command)
  } }
}
