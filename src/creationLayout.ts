type Rect = { x: number; y: number; width: number; height: number }

export function storyboardPanelPlacement(viewport: {width:number;height:number}, anchor: {x:number;y:number}) {
  const width=Math.min(520,Math.max(0,viewport.width-32))
  const maxHeight=Math.min(640,Math.max(0,viewport.height-120))
  return {left:Math.max(16+width/2,Math.min(viewport.width-16-width/2,anchor.x)),top:Math.max(16,Math.min(viewport.height-maxHeight-16,anchor.y+18))}
}

/** Place each new comparison in an unoccupied row without moving earlier work. */
export function creationCandidatePositions(source: Rect, count: number, occupied: readonly Rect[]) {
  const width = source.width, height = source.height
  const x = source.x + width + 80
  const columns = Array.from({ length: count }, (_, index) => x + index * (width + 48))
  const rows = [...new Set([source.y, ...occupied.map(rect => rect.y + rect.height + 64).filter(y => y >= source.y)])].sort((a, b) => a - b)
  const intersects = (left: number, top: number, rect: Rect) => left < rect.x + rect.width + 16 && left + width + 16 > rect.x && top < rect.y + rect.height + 16 && top + height + 16 > rect.y
  const y = rows.find(row => columns.every(column => !occupied.some(rect => intersects(column, row, rect))))
    ?? Math.max(source.y, ...occupied.map(rect => rect.y + rect.height + 64))
  return columns.map(left => ({ x: left, y }))
}

/** Keep a new media workflow out of existing nodes and groups. */
export function availableCanvasPosition(preferred:Rect,occupied:readonly Rect[]) {
  const rows=[...new Set([preferred.y,...occupied.map(rect=>rect.y+rect.height+64).filter(y=>y>=preferred.y)])].sort((a,b)=>a-b)
  const y=rows.find(top=>!occupied.some(rect=>preferred.x<rect.x+rect.width+24&&preferred.x+preferred.width+24>rect.x&&top<rect.y+rect.height+24&&top+preferred.height+24>rect.y))
    ?? Math.max(preferred.y,...occupied.map(rect=>rect.y+rect.height+64))
  return {x:preferred.x,y}
}
