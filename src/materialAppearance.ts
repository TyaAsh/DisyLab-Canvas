/* Copyright (c) 2026 DisyLab. SPDX-License-Identifier: LicenseRef-DisyLab-Proprietary */
export type MaterialAppearance = 'clear' | 'medium' | 'solid'
export const MATERIAL_APPEARANCE_KEY = 'disylab.material-appearance.v3'
let appearance: MaterialAppearance = 'medium'
const listeners = new Set<() => void>()

export function initializeMaterialAppearance() {
  appearance = 'medium'
  try {
    const saved = localStorage.getItem(MATERIAL_APPEARANCE_KEY)
    if (saved === 'clear' || saved === 'medium' || saved === 'solid') appearance = saved
  } catch { /* In-memory preferences still work when storage is unavailable. */ }
  document.documentElement.dataset.materialAppearance = appearance
}
export const getMaterialAppearance = () => appearance
export const subscribeMaterialAppearance = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function setMaterialAppearance(value: MaterialAppearance) {
  if (value !== 'clear' && value !== 'medium' && value !== 'solid') return
  if (appearance === value) return
  appearance = value
  document.documentElement.dataset.materialAppearance = value
  try { localStorage.setItem(MATERIAL_APPEARANCE_KEY, value) } catch { /* Keep the current session usable. */ }
  listeners.forEach(listener => listener())
}
