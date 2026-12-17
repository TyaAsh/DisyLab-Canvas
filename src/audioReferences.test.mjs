import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
const moduleUrl=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const compile=async name=>ts.transpileModule(await readFile(new URL(name,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const image=moduleUrl(`export const compatibleApiHeaders=(_settings,headers)=>headers;export const publicImageSourceUrl=value=>/^https?:/.test(value)?value:undefined;export const resolveProviderLabel=base=>base.includes('hfsyapi.cn')?'HFSY':'Other';`)
const transport=moduleUrl('export const providerFetch=(...args)=>globalThis.fetch(...args)')
const metadata=moduleUrl((await compile('./referenceMediaValidation.ts')).replace('export async function readReferenceMediaMetadata(', 'async function readRealReferenceMediaMetadata(')+`
export async function readReferenceMediaMetadata(_kind,_url,blob){const view=new DataView(await blob.arrayBuffer());return {duration:view.getUint32(40,true)/48000}}
`)
const source=(await compile('./audioReferences.ts')).replace("'./imageApi'",JSON.stringify(image)).replace("'./providerTransport'",JSON.stringify(transport)).replace("'./referenceMediaValidation'",JSON.stringify(metadata))
const {videoAudioRules,audioReferenceRuleText,audioMime,isAudioFile,validateAudioReferences}=await import(moduleUrl(source))
const base='https://www.hfsyapi.cn/v1'
const wav=seconds=>{const bytes=Buffer.alloc(44+seconds*48000);bytes.write('RIFF');bytes.write('WAVE',8);bytes.writeUInt32LE(seconds*48000,40);return new Blob([bytes],{type:'audio/wav'})}
test('audio validation distinguishes model variants and displays documented quantity, format and duration limits',()=>{
 assert.deepEqual([videoAudioRules(base,'happywan-720').count,videoAudioRules(base,'wan-3.0-720').count,videoAudioRules(base,'doubao-seedance-2.5').count],[10,5,10])
 assert.equal(videoAudioRules(base,'sd-2.5-v2').maxSeconds,30)
 assert.equal(videoAudioRules(base,'sd-2.5-720-v2').maxSeconds,10)
 assert.match(audioReferenceRuleText(videoAudioRules(base,'happywan-1080')),/3–45 秒.*45 秒.*15 MB/)
 assert.equal(videoAudioRules(base,'unsupported-video'),undefined)
})
test('actual audio signatures reject renamed files before metadata or upload',async()=>{
 assert.equal(await audioMime(wav(6)),'audio/wav')
 assert.equal(await audioMime(new Blob(['error page'],{type:'audio/mpeg'})),undefined)
 assert.equal(await audioMime(new Blob([new Uint8Array([255,241,80,128])])),'audio/aac')
})
test('audio preflight reports excess quantity, per-file duration and combined duration without generating',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old})
 globalThis.fetch=async url=>new Response(wav(url.includes('short')?2:8))
 const rules=videoAudioRules(base,'happywan-720'),signal=new AbortController().signal
 await validateAudioReferences(['https://fixture/one.wav'],rules,signal)
 await assert.rejects(validateAudioReferences(Array(11).fill('https://fixture/one.wav'),rules,signal),/11 段.*10 段/)
 await assert.rejects(validateAudioReferences(['https://fixture/short.wav'],rules,signal),/音频 1.*3.*45.*当前 2/)
 await assert.rejects(validateAudioReferences(Array.from({length:6},(_,i)=>`https://fixture/${i}.wav`),rules,signal),/48.00 秒.*45 秒/)
})

test('dragged audio is recognized with missing or generic OS MIME without classifying video',()=>{
 for(const name of ['voice.WAV','sound.mp3','track.m4a','fx.flac']){assert.equal(isAudioFile({name,type:''}),true);assert.equal(isAudioFile({name,type:'application/octet-stream'}),true)}
 assert.equal(isAudioFile({name:'unknown',type:'audio/wav'}),true)
 for(const name of ['video.mp4','image.png','text.txt'])assert.equal(isAudioFile({name,type:''}),false)
})
test('fixed HappyWan has separate 45-second WAV/MP3 audio limits',async t=>{
 const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});globalThis.fetch=async url=>new Response(wav(url.includes('long')?46:url.includes('twenty')?24:3))
 const rules=videoAudioRules(base,'happywan-480-fixed-nv'),signal=new AbortController().signal
 assert.deepEqual([rules.count,rules.minSeconds,rules.maxSeconds,rules.totalSeconds,rules.maxMB],[10,3,45,45,15]);assert.deepEqual(rules.types,['audio/mpeg','audio/wav','audio/x-wav'])
 await validateAudioReferences(Array(10).fill('https://fixture/three.wav'),rules,signal)
 await assert.rejects(validateAudioReferences(['https://fixture/long.wav'],rules,signal),/音频 1.*3.*45/)
 await assert.rejects(validateAudioReferences(['https://fixture/twenty.wav','https://fixture/twenty2.wav'],rules,signal),/48.00 秒.*45 秒/)
})
