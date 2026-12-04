import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import postcss from 'postcss'

function fixture(saved, dark = false) {
  const stored = new Map(saved ? [['disylab.color-appearance.v3', saved]] : [])
  const callbacks = new Set(), root = { dataset: {} }
  const media = { matches: dark, addEventListener: (_, fn) => callbacks.add(fn), removeEventListener: (_, fn) => callbacks.delete(fn) }
  const context = { exports: {}, document: { documentElement: root }, matchMedia: () => media, localStorage: { getItem: key => stored.get(key), setItem: (key,value) => stored.set(key,value) } }
  const compiled = ts.transpileModule(fs.readFileSync(new URL('./colorAppearance.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(compiled, context)
  const api = context.exports
  api.initializeColorAppearance()
  const changeSystem = value => { media.matches = value; callbacks.forEach(fn => fn()) }
  return { api, root, stored, context, changeSystem, callbacks }
}

test('appearance defaults to dark, restores an explicit light choice and never follows the OS', () => {
  const f = fixture('light', true)
  assert.equal(f.root.dataset.colorAppearance, 'light')
  f.changeSystem(false); assert.equal(f.root.dataset.colorAppearance, 'light')
  assert.equal(f.callbacks.size, 0)
  f.api.setColorAppearance('dark'); f.changeSystem(false)
  assert.equal(f.root.dataset.colorAppearance, 'dark')
  assert.equal(f.stored.get(f.api.COLOR_APPEARANCE_KEY), 'dark')
  assert.equal(fixture().root.dataset.colorAppearance, 'dark')
  assert.equal(fixture('system').root.dataset.colorAppearance, 'dark')
  f.api.setColorAppearance('system'); assert.equal(f.root.dataset.colorAppearance, 'dark')
})

test('appearance is independent of material and remains usable when storage is blocked', () => {
  const f = fixture('invalid')
  assert.equal(f.root.dataset.colorAppearance, 'dark')
  f.root.dataset.materialAppearance = 'solid'
  f.context.localStorage.setItem = () => { throw new Error('disabled') }
  let updates = 0
  const unsubscribe = f.api.subscribeColorAppearance(() => updates++)
  f.api.setColorAppearance('light'); f.api.setColorAppearance('light')
  assert.equal(updates, 1); assert.equal(f.root.dataset.materialAppearance, 'solid')
  unsubscribe(); f.api.setColorAppearance('dark'); assert.equal(updates, 1)
})

test('light glass retains readable primary and secondary text even above a black background', () => {
  const css = postcss.parse(fs.readFileSync(new URL('./light-theme-base.css', import.meta.url), 'utf8'))
  const tokens = new Map(css.nodes[0].type === 'comment' ? css.nodes[1].nodes.map(node => [node.prop,node.value]) : [])
  const rgb = key => tokens.get(key).match(/[\da-f]{2}/gi).map(hex => parseInt(hex,16) / 255)
  const lum = values => values.map(value => value <= .04045 ? value / 12.92 : ((value + .055)/1.055)**2.4).reduce((sum,value,index) => sum + value * [.2126,.7152,.0722][index],0)
  const opacity = parseFloat(tokens.get('--material-floating-opacity'))/100
  const background = lum(rgb('--surface-strong').map(value => value * opacity))
  for (const key of ['--ink','--muted']) {
    const foreground = lum(rgb(key))
    assert.ok((background + .05)/(foreground + .05) >= 4.5, `${key} must remain readable through light glass`)
  }
})

test('light legacy overrides change optical properties while preserving layout and media stages', () => {
  const css = postcss.parse(fs.readFileSync(new URL('./light-theme.css', import.meta.url), 'utf8'))
  const prohibited = /^(?:width|height|min-height|max-height|padding|margin|border-radius|font-size|display|position|transform)$/
  css.walkRules(rule => {
    assert.ok(rule.selector.includes('html[data-color-appearance="light"]'), rule.selector)
    rule.walkDecls(declaration => assert.ok(!prohibited.test(declaration.prop), `${rule.selector}: ${declaration.prop}`))
  })
})

test('every material preset has a distinct opacity and blur, with readable text over the worst contrasting backdrop',()=>{
  const sheets=['styles.css','theme-custom.css','ui-v3.css','light-theme-base.css'].map(file=>postcss.parse(fs.readFileSync(new URL(file,import.meta.url),'utf8')))
  const luminance=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)
  for(const theme of ['dark','light']){
    const presets=[]
    for(const mode of ['clear','medium','solid']){
      const tokens=new Map()
      for(const sheet of sheets)for(const rule of sheet.nodes){
        if(rule.type!=='rule'||!(rule.selector===':root'||/^html(?:\[data-(?:color|material)-appearance="\w+"\])+$/.test(rule.selector)))continue
        if(rule.selector.includes('color-appearance=')&&!rule.selector.includes(`color-appearance="${theme}"`))continue
        if(rule.selector.includes('material-appearance=')&&!rule.selector.includes(`material-appearance="${mode}"`))continue
        rule.walkDecls(d=>tokens.set(d.prop,d.value))
      }
      const token=key=>{const value=tokens.get(key);const variable=value?.match(/^var\((--[\w-]+)\)$/);return variable?token(variable[1]):value}
      const rgb=key=>token(key).match(/[\da-f]{2}/gi).map(v=>parseInt(v,16))
      const blur=parseFloat(token('--material-blur')),opacity=parseFloat(token('--material-floating-opacity'))/100
      presets.push({blur,opacity})
      if(mode==='solid'){assert.equal(blur,0);assert.equal(opacity,1)}
      for(const [base,density] of [['--surface-strong','--material-floating-opacity'],['--dialog-surface','--material-dialog-opacity'],['--surface-strong','--material-menu-opacity']]){
        const alpha=parseFloat(token(density))/100,bg=luminance(rgb(base).map(v=>v*alpha+(theme==='dark'?255:0)*(1-alpha)))
        for(const fg of ['--ink','--material-muted']){
          const text=luminance(rgb(fg)),contrast=(Math.max(bg,text)+.05)/(Math.min(bg,text)+.05)
          assert.ok(contrast>=4.5,`${theme}/${mode} ${base} ${fg}: ${contrast.toFixed(2)}`)
        }
      }
    }
    assert.equal(new Set(presets.map(p=>p.opacity)).size,3)
    assert.equal(new Set(presets.map(p=>p.blur)).size,3)
  }
})
