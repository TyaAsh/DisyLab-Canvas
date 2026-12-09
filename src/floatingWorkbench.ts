export type WorkbenchRect = { x: number; y: number; width: number; height: number }
export type WorkbenchViewport = { width: number; height: number }
export type WorkbenchResizeEdge = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
const bounded = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)
const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback
const limits = (viewport: WorkbenchViewport) => ({ minWidth: Math.min(360, Math.max(1, viewport.width - 24)), minHeight: Math.min(360, Math.max(1, viewport.height - 24)), maxWidth: Math.max(1, viewport.width - 24), maxHeight: Math.max(1, viewport.height - 24) })
export function defaultWorkbenchRect(viewport: WorkbenchViewport): WorkbenchRect {
  const width = Math.min(520, viewport.width - 24), height = Math.min(760, viewport.height - 100)
  return clampWorkbenchRect({ x: viewport.width - width - 20, y: 80, width, height }, viewport)
}
export function clampWorkbenchRect(rect: WorkbenchRect, viewport: WorkbenchViewport): WorkbenchRect {
  const l = limits(viewport)
  const width = bounded(finite(rect.width, 520), l.minWidth, l.maxWidth), height = bounded(finite(rect.height, 620), l.minHeight, l.maxHeight)
  return { x: bounded(finite(rect.x, 20), 12, Math.max(12, viewport.width - width - 12)), y: bounded(finite(rect.y, 80), 12, Math.max(12, viewport.height - height - 12)), width, height }
}
export function moveWorkbenchRect(rect: WorkbenchRect, dx: number, dy: number, viewport: WorkbenchViewport) {
  return clampWorkbenchRect({ ...rect, x: rect.x + dx, y: rect.y + dy }, viewport)
}
export function resizeWorkbenchRect(rect: WorkbenchRect, edge: WorkbenchResizeEdge, dx: number, dy: number, viewport: WorkbenchViewport): WorkbenchRect {
  const start = clampWorkbenchRect(rect, viewport), l = limits(viewport)
  let left = start.x, top = start.y, right = start.x + start.width, bottom = start.y + start.height
  if (edge.includes('w')) left = bounded(left + dx, 12, right - l.minWidth)
  if (edge.includes('e')) right = bounded(right + dx, left + l.minWidth, viewport.width - 12)
  if (edge.includes('n')) top = bounded(top + dy, 12, bottom - l.minHeight)
  if (edge.includes('s')) bottom = bounded(bottom + dy, top + l.minHeight, viewport.height - 12)
  return { x: left, y: top, width: right - left, height: bottom - top }
}
