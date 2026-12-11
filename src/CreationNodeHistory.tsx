import { History } from 'lucide-react'
import type { CanvasNode } from './App'
import type { CreationRequest } from './creationHistory'

type Props = {
  node: CanvasNode
  busy: boolean
  onRestore: (id: string) => void
  onDraft: (request: CreationRequest) => void
  onReplay: (request: CreationRequest) => void
  onBranch: () => void
  onRecover: () => void
  onCopyHosted: () => void
}

/** Extends the existing node task history; it does not create another workspace. */
export function CreationNodeHistory({ node, busy, onRestore, onDraft, onReplay, onBranch, onRecover, onCopyHosted }: Props) {
  const data = node.data
  const versions = data.kind === 'text'
    ? (data.textVersions ?? []).map(version => ({ ...version, current: version.text === data.body }))
    : data.kind === 'video'
      ? (data.videoVariants ?? []).map(version => ({ ...version, text: '', current: version.id === data.activeVideoVariantId }))
      : (data.imageVariants ?? []).map(version => ({ ...version, text: '', current: version.id === data.activeImageVariantId }))
  const receipts = [...new Map([data.pendingCreationRequest, data.creationRequest, ...versions.map(version => version.request)]
    .filter((request): request is CreationRequest => Boolean(request)).map(request => [request.id, request])).values()]
  return <section aria-label="节点版本与来源">
    <div className="output-node-task-link">
      <History size={14} /><strong>版本与来源</strong>
      <button type="button" disabled={busy} onClick={onBranch}>从当前结果继续创作</button>
      {data.imageTaskId && <button type="button" disabled={busy} onClick={onRecover}>取回原图像任务</button>}
      {data.hfsyHostedImage && <button type="button" onClick={onCopyHosted}>复制当前图片的图床链接</button>}
    </div>
    {versions.length > 0 && <div className="output-node-task-link" aria-label="可恢复版本">
      {versions.map((version, index) => <button type="button" key={version.id} disabled={busy || version.current}
        title={version.createdAt ? new Date(version.createdAt).toLocaleString() : '原有版本'}
        onClick={() => onRestore(version.id)}>{version.current ? '当前' : '恢复'} · 版本 {index + 1}</button>)}
    </div>}
    {receipts.map(request => <article className="output-history-record" key={request.id}>
      <span className="output-record-status"><History size={14} /></span>
      <div className="output-record-main">
        <header><strong>{request.model.name}</strong><time>{new Date(request.createdAt).toLocaleString()}</time></header>
        <p className="output-record-prompt">{request.prompt}</p>
        <div className="output-record-meta"><span>{request.model.connectionName}</span><span>{data.pendingCreationRequest?.id === request.id ? '待取回的请求' : '已保存的请求'}</span></div>
        <details><summary>查看参数与实际参考（{request.references.length}）</summary>
          <div className="output-error-detail"><code>{JSON.stringify(request.parameters, null, 2)}</code></div>
          {request.references.map((reference, index) => <p className="output-record-prompt" key={`${reference.nodeId ?? reference.mediaId ?? index}-${index}`}>
            {reference.name}{reference.purpose ? ` · ${reference.purpose}` : ''}{reference.text ? `\n${reference.text}` : ''}
          </p>)}
          {request.resolvedPrompt !== request.prompt && <details><summary>实际提交的完整提示词</summary><p className="output-record-prompt">{request.resolvedPrompt}</p></details>}
        </details>
        <div className="output-node-task-link">
          <button type="button" disabled={busy} onClick={() => onDraft(request)}>按此请求新建草稿</button>
          {request.kind !== 'video' && <button type="button" disabled={busy} title="向原服务商重新提交 1 次请求，按原模型计费；结果另存为新节点" onClick={() => onReplay(request)}>原请求重生成 · 1 份</button>}
        </div>
      </div>
    </article>)}
    {!receipts.length && <p className="output-record-prompt">此节点还没有保存请求来源；生成后的模型、参数和实际参考会保留在这里。</p>}
  </section>
}
