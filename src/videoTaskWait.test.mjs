import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
const source=ts.transpileModule(await readFile(new URL('./videoTaskWait.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText
const {videoWaitMessage,videoTaskConsoleUrl}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
test('waiting notice appears at five minutes and distinguishes a ready result from queued capacity',()=>{
 const start='2026-12-09T00:00:00Z',now=Date.parse(start)
 assert.equal(videoWaitMessage(start,false,now+299999),'')
 assert.match(videoWaitMessage(start,false,now+300000),/可能仍在排队或生成.*继续等待.*上游厂商/)
 assert.match(videoWaitMessage(start,true,now+300000),/已返回结果.*下载保存/)
 assert.doesNotMatch(videoWaitMessage(start,true,now+300000),/算力/)
 assert.equal(videoWaitMessage(undefined,false,now+300000),'')
 assert.equal(videoTaskConsoleUrl('https://api.hfsyapi.cn/v1'),'https://www.hfsyapi.cn/console/task')
 assert.equal(videoTaskConsoleUrl('javascript:alert(1)'),undefined)
})
