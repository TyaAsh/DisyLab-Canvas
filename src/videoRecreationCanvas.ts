export type RecreationCanvasAsset = { nodeId: string; kind: 'video' | 'image'; name: string; mediaId?: string; url?: string; publicUrl?: string; selected?: boolean }
type MediaNode = { id: string; data: { kind: string; title?: string; fileName?: string; imageMediaId?: string; imageUrl?: string; videoMediaId?: string; videoUrl?: string; mediaSourceUrl?: string } }

export function recreationCanvasAssets(nodes: MediaNode[], selected: readonly string[] = []): RecreationCanvasAsset[] {
  return nodes.flatMap<RecreationCanvasAsset>(node => {
    const data = node.data, kind = data.kind === 'video' ? 'video' : data.kind === 'image' || data.kind === 'upload' ? 'image' : undefined
    if (!kind) return []
    const mediaId = kind === 'video' ? data.videoMediaId : data.imageMediaId, url = kind === 'video' ? data.videoUrl : data.imageUrl
    if (!mediaId && !url) return []
    return [{ nodeId: node.id, kind, name: data.fileName || data.title || (kind === 'video' ? '画布视频' : '画布图片'), mediaId, url, publicUrl: data.mediaSourceUrl, selected: selected.includes(node.id) }]
  }).sort((a, b) => Number(b.selected) - Number(a.selected))
}
