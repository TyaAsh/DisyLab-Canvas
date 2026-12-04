/* Copyright (c) 2026 DisyLab. SPDX-License-Identifier: LicenseRef-DisyLab-Proprietary */

// Surface optics and individual controls use the same pointer response. The
// decoration lives outside the target, so it cannot change layout, tooltips,
// child selectors, text contrast, or the target's existing positioning.
export const reflectionSurfaces = [
  '.disy-shell button:not(:disabled)', '.disy-shell [role="button"]',
  '.disy-shell [role="tab"]', '.disy-shell summary',
  '.disy-shell input:not([type="range"]):not([type="checkbox"]):not([type="radio"])',
  '.disy-shell textarea', '.disy-shell select', '.language-options label',
  '.anchored-popover button:not(:disabled)', '.agent-select-menu button:not(:disabled)',
  '.floating-chrome', '.tool-rail', '.canvas-navigation', '.node-quick-toolbar',
  '.selection-action-toolbar', '.clip-studio-dock', '.video-node-controls',
  '.agent-panel', '.project-modal', '.prompt-library-panel', '.asset-library-modal',
  '.generation-history-modal', '.api-manager-modal', '.storage-modal', '.skill-factory-modal',
  '.confirm-dialog', '.create-project-dialog', '.skill-config-panel', '.node-search-panel',
  '.project-home-card', '.project-home-search', '.project-home-list',
  '.text-node-editor', '.image-node-editor', '.video-floating-editor', '.canvas-layers',
  '.node-menu', '.node-context-menu', '.image-more-menu', '.multi-grid-menu',
  '.editor-model-menu', '.video-model-menu', '.prompt-optimize-model-menu',
  '.video-parameter-menu', '.image-parameter-menu', '.welcome-model-menu',
  '.agent-select-menu', '.generation-control-menu', '.generation-quantity-menu',
  '.skill-glass-select-menu', '.image-skill-popover', '.agent-composer-popover',
  '.agent-parameter-popover', '.agent-image-parameter-popover', '.project-settings-popover',
  '.project-brand-menu', '.canvas-switcher-menu', '.credits-popover',
  '.welcome-agent-composer', '.toolbox-panel', '.transfer-modal', '.help-center-modal',
  '.expanded-text-editor', '.output-history-modal',
].join(',')

export function installGlassMotion() {
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const increasedContrast = matchMedia('(prefers-contrast: more)')
  let active: HTMLElement | null = null
  let optics: HTMLSpanElement | null = null
  let frame = 0
  let x = 0
  let y = 0

  const reset = () => {
    cancelAnimationFrame(frame)
    frame = 0
    optics?.remove()
    optics = null
    active = null
  }
  const update = () => {
    frame = 0
    if (!active?.isConnected) return reset()
    const bounds = active.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return reset()
    const px = Math.max(0, Math.min(1, (x - bounds.left) / bounds.width))
    const py = Math.max(0, Math.min(1, (y - bounds.top) / bounds.height))
    if (!optics) {
      optics = document.createElement('span')
      optics.setAttribute('data-glass-optics', '')
      optics.setAttribute('aria-hidden', 'true')
      document.body.appendChild(optics)
      // A noninteractive manual popover keeps the optics above native menus
      // without inheriting their transforms or fixed-position containing block.
      if (typeof optics.showPopover === 'function') {
        optics.setAttribute('popover', 'manual')
        optics.showPopover()
      }
    }
    const style = optics.style
    const targetStyle = getComputedStyle(active)
    style.left = `${bounds.left}px`
    style.top = `${bounds.top}px`
    style.width = `${bounds.width}px`
    style.height = `${bounds.height}px`
    style.borderRadius = targetStyle.borderRadius
    style.setProperty('--glass-light-x', `${px * 100}%`)
    style.setProperty('--glass-light-y', `${py * 100}%`)
    // A stable environment light is only nudged by the pointer. A cursor-centred
    // angle spins abruptly through 180° near the centre and looks like a spotlight.
    const lightX = -.85 + (px - .5) * .38
    const lightY = -.85 + (py - .5) * .38
    style.setProperty('--glass-angle', `${Math.atan2(lightY, lightX) * 180 / Math.PI + 450}deg`)
  }
  const move = (event: PointerEvent) => {
    // Reduced transparency thickens the material; it must not disable hover.
    if (event.pointerType !== 'mouse' || event.buttons || !finePointer.matches || reducedMotion.matches || increasedContrast.matches) return reset()
    const next = event.target instanceof Element ? event.target.closest<HTMLElement>(reflectionSurfaces) : null
    // Canvas content and every control nested in a node are explicitly excluded.
    // Their existing selected/hover outlines remain the sole visual treatment.
    if (next?.closest('.react-flow__node,.disy-node,.canvas-group-node')) return reset()
    if (next?.matches(':disabled,[aria-disabled="true"]')) return reset()
    if (next !== active) { reset(); active = next }
    if (!active) return
    x = event.clientX
    y = event.clientY
    if (!frame) frame = requestAnimationFrame(update)
  }
  const leave = (event: PointerEvent) => {
    if (active && (!(event.relatedTarget instanceof Node) || !active.contains(event.relatedTarget))) reset()
  }
  document.addEventListener('pointermove', move, { passive: true })
  document.addEventListener('pointerup', move, { passive: true })
  document.addEventListener('pointerout', leave, { passive: true })
  document.addEventListener('pointerdown', reset, { passive: true })
  document.addEventListener('scroll', reset, { capture: true, passive: true })
  document.documentElement.addEventListener('pointerleave', reset)
  window.addEventListener('blur', reset)
  window.addEventListener('resize', reset)
  reducedMotion.addEventListener('change', reset)
  increasedContrast.addEventListener('change', reset)
  finePointer.addEventListener('change', reset)
  return () => {
    reset()
    document.removeEventListener('pointermove', move)
    document.removeEventListener('pointerup', move)
    document.removeEventListener('pointerout', leave)
    document.removeEventListener('pointerdown', reset)
    document.removeEventListener('scroll', reset, true)
    document.documentElement.removeEventListener('pointerleave', reset)
    window.removeEventListener('blur', reset)
    window.removeEventListener('resize', reset)
    reducedMotion.removeEventListener('change', reset)
    increasedContrast.removeEventListener('change', reset)
    finePointer.removeEventListener('change', reset)
  }
}
