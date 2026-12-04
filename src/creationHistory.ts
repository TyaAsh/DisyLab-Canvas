/** Request receipts are data, never connection settings (in particular, never credentials). */
export type CreationReference = {
  kind: 'text' | 'image' | 'video' | 'audio'
  name: string
  nodeId?: string
  mediaId?: string
  url?: string
  text?: string
  purpose?: string
}
export type CreationRequest = {
  id: string
  createdAt: string
  kind: 'text' | 'image' | 'video'
  prompt: string
  resolvedPrompt: string
  model: { connectionId: string; connectionName: string; id: string; name: string }
  origin: { projectId: string; canvasId: string; nodeId: string; sourceNodeId?: string; versionId?: string }
  parameters: Record<string, string | number | boolean | undefined>
  references: CreationReference[]
}
export type TextVersion = { id: string; createdAt: string; text: string; request?: CreationRequest }
export type AssetBrief = {
  category: string
  preserve: string
  editable: string
  purpose: string
}

export function creationRequest(input: Omit<CreationRequest, 'id' | 'createdAt'>): CreationRequest {
  // Explicitly project allowed fields. Callers may pass a connection object by mistake.
  const { kind, prompt, resolvedPrompt, model, origin } = input
  return {
    id: crypto.randomUUID(), createdAt: new Date().toISOString(), kind, prompt, resolvedPrompt,
    model: { connectionId: model.connectionId, connectionName: model.connectionName, id: model.id, name: model.name },
    origin: { projectId: origin.projectId, canvasId: origin.canvasId, nodeId: origin.nodeId, sourceNodeId: origin.sourceNodeId, versionId: origin.versionId },
    parameters: Object.fromEntries(Object.entries(input.parameters).filter(([key, value]) => !/key|token|secret|authorization|password/i.test(key) && ['string', 'number', 'boolean'].includes(typeof value))),
    references: input.references.map(({ kind, name, nodeId, mediaId, url, text, purpose }) => ({ kind, name, nodeId, mediaId, url, text, purpose })),
  }
}

export function appendTextVersion(data: { body: string; textVersions?: TextVersion[] }, text: string, request: CreationRequest) {
  const previous = data.textVersions?.length ? [...data.textVersions] : data.body.trim()
    ? [{ id: `text-original-${request.origin.nodeId}`, text: data.body, createdAt: '' }] : []
  if (data.body.trim() && !previous.some(version => version.text === data.body)) previous.push({ id: `text-manual-${crypto.randomUUID()}`, text: data.body, createdAt: new Date().toISOString() })
  const version: TextVersion = { id: `text-${request.id}`, createdAt: new Date().toISOString(), text, request }
  return { body: text, textVersions: [...previous, version], activeTextVersionId: version.id }
}

export function assetBriefGuide(brief?: AssetBrief) {
  if (!brief) return ''
  const categories:Record<string,string>={product:'产品',character:'角色',scene:'场景',style:'风格',other:'其他'}
  const purposes:Record<string,string>={subject:'主体外观',style:'风格',composition:'构图',other:'其他'}
  return [brief.category !== 'other' && `素材类型：${categories[brief.category]||brief.category}`, `参考用途：${purposes[brief.purpose]||brief.purpose}`, brief.preserve.trim() && `必须保留：${brief.preserve.trim()}`, brief.editable.trim() && `允许修改：${brief.editable.trim()}`].filter(Boolean).join('\n')
}

type BriefReference = { nodeId?: string; mediaId?: string; url?: string; name?: string }
type BriefSource = BriefReference & { nodeId: string; name: string; brief?: AssetBrief }

/** Only explicitly selected inputs contribute constraints; explicit node IDs take priority. */
export function assetBriefReferenceGuide(references: readonly BriefReference[], sources: readonly BriefSource[]) {
  const used = new Set<string>()
  return references.flatMap(reference => {
    const source = sources.find(item => item.brief && (reference.nodeId ? item.nodeId === reference.nodeId : reference.mediaId ? item.mediaId === reference.mediaId : Boolean(reference.url && item.url === reference.url)))
    if (!source || used.has(source.nodeId)) return []
    used.add(source.nodeId)
    return [`素材 ${reference.name || source.name}：\n${assetBriefGuide(source.brief)}`]
  }).join('\n\n')
}

/** Run independent candidates once; never reissue successes after a partial failure. */
export async function runCandidateQueue<T>(items: readonly T[], run: (item: T, index: number) => Promise<void>, signal: AbortSignal, concurrency = 2) {
  let cursor = 0
  const failures: { index: number; error: unknown }[] = []
  await Promise.all(Array.from({ length: Math.min(items.length, Math.max(1, Math.min(2, concurrency))) }, async () => {
    while (!signal.aborted) {
      const index = cursor++
      if (index >= items.length) break
      try { await run(items[index], index) } catch (error) { failures.push({ index, error }) }
    }
  }))
  return { failures, started: Math.min(cursor, items.length), cancelled: signal.aborted }
}
