import type { RecreationGraphNode } from './videoRecreationGraph'

export const recreationGroupId = (ownerId: string) => `recreation-group-${ownerId}`
export function recreationAbsolutePosition(nodes: RecreationGraphNode[], node: RecreationGraphNode) {
  const position = { ...node.position }, visited = new Set([node.id])
  let parentId = node.parentId
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId)
    const parent = nodes.find(item => item.id === parentId)
    if (!parent) break
    position.x += parent.position.x; position.y += parent.position.y; parentId = parent.parentId
  }
  return position
}
const size = (node: RecreationGraphNode) => ({ width: Number(node.style?.width) || (node.data.kind === 'text' ? 440 : 340), height: Number(node.style?.height) || (node.data.videoRecreation ? 360 : 280) })

/** One stable task group, with its plan on the left and prompt/result pairs in ordered rows. */
export function layoutRecreationNodes<N extends RecreationGraphNode>(nodes: N[], ownerId: string, fallback: { x: number; y: number }): N[] {
  const owner = nodes.find(node => node.id === ownerId)
  if (!owner) return nodes
  const groupId = recreationGroupId(ownerId), previous = nodes.find(node => node.id === groupId)
  const members = nodes.filter(node => node.id === ownerId || node.data.videoRecreationAsset?.taskNodeId === ownerId || node.data.videoRecreationPrompt?.taskNodeId === ownerId)
  const memberIds = new Set(members.map(node => node.id))
  const plannedRows = owner.data.videoRecreation?.referenceMode === 'direct' ? 0 : owner.data.videoRecreation?.plan?.shots.length ?? 0
  const signature = `plan:${plannedRows}|` + members.map(node => `${node.id}:${size(node).width}:${size(node).height}`).sort().join('|')
  if (previous?.data.videoRecreationGroup?.layoutSignature === signature && members.every(node => node.parentId === groupId)) return nodes
  const pad = 32, top = 64, gap = 60, positions = new Map<string, { x: number; y: number }>()
  const prompts = new Map(members.filter(node => node.data.videoRecreationPrompt).map(node => [node.data.videoRecreationPrompt!.assetNodeId, node]))
  const leftNodes = members.filter(node => node.data.videoRecreationAsset?.role === 'source')
  const pairs = members.filter(node => node.data.videoRecreationAsset && node.data.videoRecreationAsset.role !== 'source').sort((a, b) => {
    const ac = a.data.videoRecreationAsset!, bc = b.data.videoRecreationAsset!
    const order = (role: string) => role === 'review' ? -1 : role === 'keyframe' ? 0 : role === 'clip' ? 1 : 2
    return order(ac.role) - order(bc.role) || (ac.index ?? 0) - (bc.index ?? 0) || (ac.request?.submittedAt || '').localeCompare(bc.request?.submittedAt || '')
  })
  const pairedPromptIds = new Set(pairs.map(node => prompts.get(node.id)?.id).filter(Boolean))
  leftNodes.push(...members.filter(node => node.data.videoRecreationPrompt && !pairedPromptIds.has(node.id)))
  const leftWidth = Math.max(size(owner).width, ...leftNodes.map(node => size(node).width))
  const promptWidth = Math.max(440, ...Array.from(prompts.values()).map(node => size(node).width))
  const promptX = pad + leftWidth + 90, resultX = promptX + promptWidth + gap
  positions.set(ownerId, { x: pad, y: top })
  let leftY = top + size(owner).height + gap, rowY = top, right = pad + leftWidth
  for (const node of leftNodes) { positions.set(node.id, { x: pad, y: leftY }); leftY += size(node).height + gap }
  for (const node of pairs) {
    const prompt = prompts.get(node.id)
    if (prompt) positions.set(prompt.id, { x: promptX, y: rowY })
    positions.set(node.id, { x: resultX, y: rowY })
    rowY += Math.max(size(node).height, prompt ? size(prompt).height : 0) + gap
    right = Math.max(right, resultX + size(node).width)
  }
  const previewRows = Math.max(plannedRows, pairs.filter(node => node.data.videoRecreationAsset?.role !== 'result').length)
  const width = Math.max(right, resultX + 480) + pad, height = Math.max(top + size(owner).height, leftY - gap, rowY - gap, top + previewRows * 340 + 384) + pad
  const anchor = owner.parentId && !nodes.some(node => node.id === owner.parentId) ? fallback : recreationAbsolutePosition(nodes, owner)
  let position = previous?.position ?? { x: anchor.x - pad, y: anchor.y - top }
  const expanded = !previous || width > (previous.data.groupExpandedWidth || Number(previous.style?.width) || 0) || height > (previous.data.groupExpandedHeight || Number(previous.style?.height) || 0)
  if (expanded && !previous?.parentId) {
    const foreign = nodes.filter(node => !memberIds.has(node.id) && node.id !== groupId && node.parentId !== groupId)
    const preferred = previous?.position || { x: anchor.x - pad, y: anchor.y - top }
    for (let attempt = 0; attempt <= foreign.length + 1; attempt++) {
      const candidate = { x: preferred.x + attempt * (width + 100), y: preferred.y }
      const blocked = foreign.some(node => {
        const p = recreationAbsolutePosition(nodes, node), s = size(node)
        return candidate.x < p.x + s.width + 30 && candidate.x + width + 30 > p.x && candidate.y < p.y + s.height + 30 && candidate.y + height + 30 > p.y
      })
      if (!blocked) { position = candidate; break }
    }
  }
  const group = { ...previous, id: groupId, type: 'disy', position,
    style: previous?.data.groupCollapsed ? previous.style : { ...previous?.style, width, height },
    data: { ...previous?.data, kind: 'group', title: previous?.data.title || `视频复刻 · ${owner.data.videoRecreation?.source?.name || '制作任务'}`, body: '', groupColor: previous?.data.groupColor || 'rgba(72, 76, 73, .16)', groupIcon: previous?.data.groupIcon || 'folder', groupCollapsed: previous?.data.groupCollapsed ?? false, groupNodeCount: members.length, groupExpandedWidth: width, groupExpandedHeight: height, videoRecreationGroup: { taskNodeId: ownerId, layoutSignature: signature } },
  } as N
  const next = [group, ...nodes.filter(node => node.id !== groupId).map(node => memberIds.has(node.id) ? { ...node, parentId: groupId, extent: undefined, position: positions.get(node.id) || { x: pad, y: leftY } } : node)]
  const depth = (node: N) => { let level = 0, parentId = node.parentId; const seen = new Set<string>(); while (parentId && !seen.has(parentId)) { seen.add(parentId); level++; parentId = next.find(item => item.id === parentId)?.parentId } return level }
  return next.sort((a, b) => depth(a) - depth(b))
}
