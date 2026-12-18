import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'
let source=ts.transpileModule(await fs.readFile(new URL('./canvasSubscriptions.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace("from 'react'",`from ${JSON.stringify(import.meta.resolve('react'))}`)
const {KeyedCanvasStore}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
test('one node progress update never notifies unrelated node subscribers; removal and unmount clean up',()=>{
 const store=new KeyedCanvasStore(),a={percent:28},b={percent:90};let one=0,two=0
 const unsub=store.subscribe('a',()=>one++);store.subscribe('b',()=>two++)
 store.replace(new Map([['a',a],['b',b]]));assert.equal(one,1);assert.equal(two,1)
 store.replace(new Map([['a',{percent:50}],['b',b]]));assert.equal(one,2);assert.equal(two,1)
 store.replace(new Map([['b',b]]));assert.equal(one,3);assert.equal(store.get('a'),undefined)
 unsub();store.replace(new Map([['a',a],['b',b]]));assert.equal(one,3);assert.equal(two,1)
})
