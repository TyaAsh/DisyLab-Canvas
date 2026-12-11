import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { clampWorkbenchRect, defaultWorkbenchRect, moveWorkbenchRect, resizeWorkbenchRect, type WorkbenchRect, type WorkbenchResizeEdge } from './floatingWorkbench'

const STORAGE_KEY = 'disylab.video-recreation-window.v1'
const viewport = () => ({ width: window.innerWidth, height: window.innerHeight })
function initialRect() {
  try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); if (value && typeof value === 'object') return clampWorkbenchRect(value, viewport()) } catch { /* Use the default if a saved preference cannot be read. */ }
  return defaultWorkbenchRect(viewport())
}
export function useFloatingWorkbench() {
  const [rect, setRect] = useState(initialRect)
  const [interacting, setInteracting] = useState(false)
  const current = useRef(rect)
  const active = useRef<{ pointer: number; edge?: WorkbenchResizeEdge; start: WorkbenchRect; x: number; y: number } | null>(null)
  const frame = useRef<number | null>(null)
  const remember = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(current.current)) } catch { /* Window movement remains usable without storage. */ } }
  const publish = (value: WorkbenchRect) => {
    current.current = value
    if (frame.current !== null) return
    frame.current = requestAnimationFrame(() => { frame.current = null; setRect(current.current) })
  }
  useEffect(() => {
    const resize = () => { const value = clampWorkbenchRect(current.current, viewport()); current.current = value; setRect(value) }
    window.addEventListener('resize', resize)
    return () => { window.removeEventListener('resize', resize); if (frame.current !== null) cancelAnimationFrame(frame.current) }
  }, [])
  const start = (event: ReactPointerEvent<HTMLElement>, edge?: WorkbenchResizeEdge) => {
    if (event.button !== 0) return
    if (!edge && (event.target as HTMLElement).closest('button,input,textarea,select,a,[role=combobox]')) return
    event.preventDefault(); event.stopPropagation()
    active.current = { pointer: event.pointerId, edge, start: current.current, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
    setInteracting(true)
  }
  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = active.current
    if (!gesture || gesture.pointer !== event.pointerId) return
    event.preventDefault(); event.stopPropagation()
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y
    publish(gesture.edge ? resizeWorkbenchRect(gesture.start, gesture.edge, dx, dy, viewport()) : moveWorkbenchRect(gesture.start, dx, dy, viewport()))
  }
  const end = (event: ReactPointerEvent<HTMLElement>) => {
    if (!active.current || active.current.pointer !== event.pointerId) return
    event.stopPropagation(); active.current = null; setInteracting(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null }
    setRect(current.current); remember()
  }
  const keyboardResize = (event: ReactKeyboardEvent<HTMLElement>, edge: WorkbenchResizeEdge) => {
    const directions: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault(); event.stopPropagation()
    const value = resizeWorkbenchRect(current.current, edge, ...direction, viewport())
    current.current = value; setRect(value); remember()
  }
  return {
    style: { left: rect.x, top: rect.y, width: rect.width, height: rect.height, right: 'auto', bottom: 'auto', maxHeight: 'none' } as CSSProperties,
    interacting,
    dragProps: { onPointerDown: (event: ReactPointerEvent<HTMLElement>) => start(event), onPointerMove: move, onPointerUp: end, onPointerCancel: end },
    resizeProps: (edge: WorkbenchResizeEdge) => ({ onPointerDown: (event: ReactPointerEvent<HTMLElement>) => start(event, edge), onPointerMove: move, onPointerUp: end, onPointerCancel: end, onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => keyboardResize(event, edge) }),
  }
}
