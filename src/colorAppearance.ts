export type ColorAppearance = 'dark' | 'light'
export const COLOR_APPEARANCE_KEY = 'disylab.color-appearance.v3'
let appearance: ColorAppearance = 'dark'
const listeners = new Set<() => void>()

function applyAppearance() {
  document.documentElement.dataset.colorAppearance = getResolvedColorAppearance()
  listeners.forEach(listener => listener())
}
export const getResolvedColorAppearance = (): 'dark' | 'light' => appearance

export function initializeColorAppearance() {
  appearance = 'dark'
  try {
    const saved = localStorage.getItem(COLOR_APPEARANCE_KEY)
    if (saved === 'dark' || saved === 'light') appearance = saved
  } catch { /* Keep an in-memory preference when local storage is unavailable. */ }
  applyAppearance()
}

export const getColorAppearance = () => appearance
export const subscribeColorAppearance = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function setColorAppearance(value: ColorAppearance) {
  if (value !== 'dark' && value !== 'light') return
  if (value === appearance) return
  appearance = value
  applyAppearance()
  try { localStorage.setItem(COLOR_APPEARANCE_KEY, value) } catch { /* Retain the current session. */ }
}
