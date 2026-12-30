import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import postcss from 'postcss'

const compile = file => ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

test('pointer lighting is masked to the rim and never changes surface fill or node styles', () => {
  const css = postcss.parse(fs.readFileSync(new URL('./ui-v3.css', import.meta.url), 'utf8'))
  let rim = false
  css.walkRules(rule => {
    assert.ok(!rule.selector.includes('.disy-node'), 'Canvas node appearance must remain untouched')
    if (rule.selector.includes('[data-glass-optics]::before')) {
      rim ||= rule.nodes.some(node => node.prop === 'mask-composite' && node.value === 'exclude')
    }
    assert.ok(!rule.selector.includes('[data-glass-optics]::after'), 'No pointer-lit interior layer')
    rule.walkDecls(declaration => {
      if (!rule.selector.includes('[data-glass-optics]')) {
        assert.ok(!declaration.value.includes('--glass-'), 'Surface fill cannot depend on pointer position')
        assert.ok(!/^(border-radius|width|height|padding|margin|font-size|color)$/.test(declaration.prop), 'Original geometry/type/palette must remain unchanged')
      }
    })
  })
  assert.ok(rim)
})

function fixture(preferences = {}) {
  const listeners = new Map(), overlays = [], frames = new Map()
  let nextFrame = 0
  const eventTarget = prefix => ({
    addEventListener: (name, callback) => listeners.set(prefix + name, callback),
    removeEventListener: name => listeners.delete(prefix + name),
  })
  class Element {
    isConnected = true
    disabled = false
    inNode = false
    closest(selector) {
      if (selector === '.react-flow__node,.disy-node,.canvas-group-node') return this.inNode ? this : null
      this.selector = selector; return this
    }
    matches() { return this.disabled }
    contains(other) { return other === this }
    getBoundingClientRect() { return { left: 10, top: 20, width: 200, height: 100 } }
  }
  const media = new Map()
  const context = {
    exports: {}, Element, Node: Element,
    matchMedia: query => {
      const value = { ...eventTarget(query), matches: preferences[query] ?? query.includes('pointer: fine') }
      media.set(query, value)
      return value
    },
    getComputedStyle: () => ({ borderRadius: '11px' }),
    document: {
      ...eventTarget('doc'), documentElement: eventTarget('html'),
      body: { appendChild: node => overlays.push(node) },
      createElement: () => ({
        style: { setProperty(name, value) { this[name] = value } },
        setAttribute() {}, showPopover() {}, remove() { overlays.splice(overlays.indexOf(this), 1) },
      }),
    },
    window: eventTarget('win'),
    requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame },
    cancelAnimationFrame: id => frames.delete(id),
  }
  vm.runInNewContext(compile('./glassMotion.ts'), context)
  const dispose = context.exports.installGlassMotion()
  const target = new Element()
  const move = (extra = {}) => listeners.get('docpointermove')({ pointerType: 'mouse', buttons: 0, target, clientX: 60, clientY: 45, ...extra })
  const flush = () => { for (const [id, callback] of frames) { frames.delete(id); callback() } }
  return { listeners, overlays, frames, target, media, move, flush, dispose }
}

test('reflection follows the actual hit target and copies bounds/radius without changing its DOM or styles', () => {
  const f = fixture()
  f.move(); f.move(); assert.equal(f.frames.size, 1); f.flush()
  const overlay = f.overlays[0]
  assert.equal(overlay.style.left, '10px'); assert.equal(overlay.style.borderRadius, '11px')
  assert.equal(overlay.style['--glass-light-x'], '25%')
  const before = overlay.style['--glass-angle']
  f.move({ clientX: 190, clientY: 100 }); f.flush()
  assert.notEqual(overlay.style['--glass-angle'], before)
  assert.equal(f.target.style, undefined)
  assert.match(f.target.selector, /\.disy-shell button:not\(:disabled\)/)
  assert.match(f.target.selector, /\.help-center-modal/)
  f.dispose(); assert.equal(f.overlays.length, 0); assert.equal(f.listeners.size, 0)
})

test('canvas nodes and controls inside them never receive a reflection overlay', () => {
  const f = fixture()
  f.target.inNode = true
  f.move(); f.flush(); assert.equal(f.overlays.length, 0)
  f.target.inNode = false
  f.move(); f.flush(); assert.equal(f.overlays.length, 1)
  f.target.inNode = true
  f.move(); f.flush(); assert.equal(f.overlays.length, 0)
  f.dispose()
})

test('pointer movement only nudges the environment light and cannot flip it at the surface centre', () => {
  const f = fixture(), angles = []
  for (const [clientX, clientY] of [[10,20],[210,20],[210,120],[10,120],[109.9,70],[110.1,70]]) {
    f.move({ clientX, clientY }); f.flush()
    angles.push(parseFloat(f.overlays[0].style['--glass-angle']))
  }
  assert.ok(Math.max(...angles) - Math.min(...angles) < 30)
  assert.ok(Math.abs(angles[4] - angles[5]) < .1)
  f.dispose()
})

test('reduced transparency never silently disables pointer reflections', () => {
  const f = fixture({ '(prefers-reduced-transparency: reduce)': true })
  f.move(); f.flush(); assert.equal(f.overlays.length, 1); f.dispose()
})

for (const query of ['(prefers-reduced-motion: reduce)', '(prefers-contrast: more)']) {
  test(`${query} suppresses optical motion`, () => {
    const f = fixture({ [query]: true }); f.move(); f.flush()
    assert.equal(f.overlays.length, 0); f.dispose()
  })
}

test('touch, dragging, disabled controls and detached targets never leave a reflection behind', () => {
  const f = fixture()
  for (const extra of [{ pointerType: 'touch' }, { buttons: 1 }]) {
    f.move(extra); f.flush(); assert.equal(f.overlays.length, 0)
  }
  f.target.disabled = true; f.move(); f.flush(); assert.equal(f.overlays.length, 0)
  f.target.disabled = false; f.move(); f.target.isConnected = false; f.flush()
  assert.equal(f.overlays.length, 0); f.dispose()
})

for (const name of ['docpointerdown', 'docscroll', 'winblur', 'winresize']) {
  test(`${name} clears stale optics`, () => {
    const f = fixture(); f.move(); f.flush(); assert.equal(f.overlays.length, 1)
    f.listeners.get(name)(); assert.equal(f.overlays.length, 0); f.dispose()
  })
}

test('material appearance is explicit, persistent, and usable without storage access', () => {
  const stored = new Map(), root = { dataset: {} }, context = { exports: {}, document: { documentElement: root }, localStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) } }
  vm.runInNewContext(compile('./materialAppearance.ts'), context)
  const api = context.exports
  api.initializeMaterialAppearance(); assert.equal(root.dataset.materialAppearance, 'medium')
  let changes = 0
  const unsubscribe = api.subscribeMaterialAppearance(() => changes++)
  api.setMaterialAppearance('clear'); assert.equal(changes, 1)
  assert.equal(stored.get(api.MATERIAL_APPEARANCE_KEY), 'clear')
  context.localStorage.setItem = () => { throw new Error('disabled') }
  api.setMaterialAppearance('solid'); assert.equal(root.dataset.materialAppearance, 'solid')
  unsubscribe(); api.setMaterialAppearance('medium'); assert.equal(changes, 2)
  stored.set(api.MATERIAL_APPEARANCE_KEY, 'glass'); api.initializeMaterialAppearance()
  assert.equal(root.dataset.materialAppearance, 'medium')
})
