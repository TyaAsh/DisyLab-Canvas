export type StoryboardShot = { id: string; nodeId: string; sourceKind?:'image'|'video'; videoNodeId?:string; title: string; prompt: string; seconds: number; locked: boolean }
export type Storyboard = { title: string; shots: StoryboardShot[] }

type MediaNode={id:string;data:{kind:string;title:string;body:string;promptText?:string;videoDuration?:number;imageUrl?:string;imageMediaId?:string}}
export function isStoryboardMedia(node:MediaNode){
  return node.data.kind==='video'||(['image','upload'].includes(node.data.kind)&&Boolean(node.data.imageUrl||node.data.imageMediaId))
}
export function storyboardShotFromMedia(node:MediaNode):StoryboardShot{
  if(!isStoryboardMedia(node))throw new Error('请选择图片或视频节点')
  const sourceKind=node.data.kind==='video'?'video':'image'
  return {id:crypto.randomUUID(),nodeId:node.id,sourceKind,title:node.data.title,prompt:node.data.promptText??(sourceKind==='video'?node.data.body:''),seconds:Math.max(1,Math.min(120,sourceKind==='video'?node.data.videoDuration||4:4)),locked:false}
}
export const storyboardVideoNodeId=(shot:StoryboardShot)=>shot.sourceKind==='image'?shot.videoNodeId:shot.nodeId

/** Adding a continuation preserves the existing shot and its lock/version binding. */
export function insertStoryboardShotAfter(board: Storyboard, sourceId: string, next: StoryboardShot): Storyboard {
  const index = board.shots.findIndex(shot => shot.id === sourceId)
  if (index < 0) throw new Error('原镜头已不在分镜中')
  const videoId = storyboardVideoNodeId(next)
  if (board.shots.some(shot => shot.id === next.id || shot.nodeId === next.nodeId || videoId && storyboardVideoNodeId(shot) === videoId)) return board
  return { ...board, shots:[...board.shots.slice(0,index+1),next,...board.shots.slice(index+1)] }
}

export function changeStoryboardShot(board: Storyboard, id: string, patch: Partial<Pick<StoryboardShot, 'title' | 'prompt' | 'seconds' | 'locked'>>) {
  const shot = board.shots.find(item => item.id === id)
  if (!shot) throw new Error('镜头已不存在')
  if (shot.locked && Object.keys(patch).some(key => key !== 'locked')) throw new Error('请先解锁镜头再编辑')
  if (patch.seconds !== undefined && (!Number.isFinite(patch.seconds) || patch.seconds < 1 || patch.seconds > 120)) throw new Error('镜头时长应在 1–120 秒之间，生成时还需符合模型限制')
  return { ...board, shots: board.shots.map(item => item.id === id ? { ...item, ...patch } : item) }
}

export function moveStoryboardShot(board: Storyboard, id: string, direction: -1 | 1) {
  const index = board.shots.findIndex(item => item.id === id), nextIndex = index + direction
  if (index < 0 || nextIndex < 0 || nextIndex >= board.shots.length) return board
  const shots = [...board.shots]
  ;[shots[index], shots[nextIndex]] = [shots[nextIndex], shots[index]]
  return { ...board, shots }
}

export function removeStoryboardShot(board: Storyboard, id: string) {
  if (board.shots.find(shot => shot.id === id)?.locked) throw new Error('请先解锁镜头再移出分镜')
  return { ...board, shots: board.shots.filter(shot => shot.id !== id) }
}
