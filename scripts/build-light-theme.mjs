// Generate light-only replacements for legacy literal colors. Geometry, media
// rendering and the original dark declarations remain owned by their sources.
import fs from 'node:fs/promises'
import postcss from 'postcss'

const sources = ['styles.css', 'theme-custom.css', 'toolbox.css', 'canvas-layers.css', 'local-cutout.css']
const colorPattern = /#[\da-f]{3,8}\b|\brgba?\([\d.,%\s]+\)|\b(?:white|black)\b/gi
const excluded = /(?:video-node-controls|video-player|video-node-player|video-preview|image-preview|library-gallery|asset-card-actions|asset-kind-badge|asset-count-badge|image-reference-badge|image-variant-badge|lighting-|studio-light|watermark-stage|mask-preview|clip-player|crop-stage|grid-preview|brand-logo|brand-gradient)/
const eligible = /^(?:color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left))?(?:-color)?|box-shadow|text-shadow|outline(?:-color)?|fill|stroke|scrollbar-color)$/

function parseColor(value) {
  if (/^(?:black|white)$/i.test(value)) return value === 'black' ? [0, 0, 0, 1] : [255, 255, 255, 1]
  if (value[0] === '#') {
    let hex = value.slice(1)
    if (hex.length < 5) hex = [...hex].map(char => char + char).join('')
    if (hex.length !== 6 && hex.length !== 8) return
    return [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16)).concat(hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1)
  }
  const parts = value.slice(value.indexOf('(') + 1, -1).split(',').map(Number)
  return parts.length >= 3 && parts.every(Number.isFinite) ? [...parts.slice(0, 3), parts[3] ?? 1] : undefined
}

function adaptColor(value, property) {
  const color = parseColor(value)
  if (!color) return value
  const [r, g, b, alpha] = color
  if (Math.max(r, g, b) - Math.min(r, g, b) > 46) return value
  const luminance = (r + g + b) / 3
  const rgba = (rgb, opacity = alpha) => `rgba(${rgb.join(',')},${Number(opacity.toFixed(3))})`
  if (/^(?:color|fill|stroke|text-shadow)$/.test(property)) {
    if (luminance < 115) return value // Dark labels on brand/primary buttons.
    return luminance > 200 ? 'var(--ink)' : 'var(--muted)'
  }
  if (property === 'box-shadow') return luminance < 130 ? rgba([29, 43, 60], alpha * .24) : rgba([255, 255, 255], Math.max(alpha, .5))
  if (/border|outline|scrollbar/.test(property)) return rgba([55, 69, 85], alpha < 1 ? Math.max(.08, alpha * .55) : .23)
  if (/background/.test(property)) {
    if (alpha < .5) return luminance > 180 ? rgba([40, 55, 72], alpha * .42) : rgba([40, 55, 72], alpha * .2)
    const level = luminance < 18 ? 242 : luminance < 55 ? 250 : 255
    return rgba([level, level + (level < 255 ? 1 : 0), level + (level < 254 ? 2 : 0)], alpha)
  }
  return value
}

const rules = []
for (const file of sources) {
  const sheet = postcss.parse(await fs.readFile(new URL(`../src/${file}`, import.meta.url), 'utf8'))
  sheet.walkRules(rule => {
    if (rule.parent?.type === 'atrule' && /keyframes/.test(rule.parent.name)) return
    const selectors = rule.selectors.filter(selector => !excluded.test(selector) && !/:root|data-color-appearance/.test(selector))
    if (!selectors.length) return
    const declarations = []
    for (const declaration of rule.nodes.filter(node => node.type === 'decl')) {
      if (declaration.prop === 'color-scheme') { declarations.push('color-scheme: light;'); continue }
      if (!eligible.test(declaration.prop) || /url\(/.test(declaration.value)) continue
      // Backdrop dimming still separates a dialog from the canvas in light mode.
      if (/backdrop/.test(rule.selector) && declaration.prop.startsWith('background')) continue
      const next = declaration.value.replace(colorPattern, token => adaptColor(token, declaration.prop))
      if (next !== declaration.value) declarations.push(`${declaration.prop}: ${next}${declaration.important ? ' !important' : ''};`)
    }
    if (!declarations.length) return
    let output = `${selectors.map(selector => `html[data-color-appearance="light"] ${selector}`).join(',\n')} { ${declarations.join(' ')} }`
    for (let parent = rule.parent; parent?.type === 'atrule'; parent = parent.parent) {
      if (['media', 'supports', 'container'].includes(parent.name)) output = `@${parent.name} ${parent.params} {\n${output}\n}`
    }
    rules.push(output)
  })
}
const header = await fs.readFile(new URL('../src/light-theme-base.css', import.meta.url), 'utf8')
const output = `${header}\n/* Legacy surface coverage; regenerate with node scripts/build-light-theme.mjs. */\n${rules.join('\n')}\n`
await fs.writeFile(new URL('../src/light-theme.css', import.meta.url), output)
console.log(`Light appearance: ${rules.length} legacy surface overrides, no geometry changes.`)
