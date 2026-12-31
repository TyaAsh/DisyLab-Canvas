import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import ts from 'typescript'

// Publish completed, reviewed provider clips. This script never calls a model.
const root=fileURLToPath(new URL('../',import.meta.url))
const args=process.argv.slice(2)
const option=name=>{const index=args.indexOf(name);return index<0?undefined:args[index+1]}
const batch=option('--batch')
if(batch){
  const jobs=JSON.parse(await fs.readFile(path.resolve(batch),'utf8'))
  if(!Array.isArray(jobs)||jobs.length>20)throw new Error('Expected at most 20 clip jobs')
  for(const job of jobs){
    const childArgs=[fileURLToPath(import.meta.url),'--id',job.id,'--source',job.source,'--ffmpeg',option('--ffmpeg')||'ffmpeg',...(job.effect?['--effect',job.effect]:[])]
    const result=spawnSync(process.execPath,childArgs,{encoding:'utf8',windowsHide:true,maxBuffer:4*1024**2})
    if(result.error)throw result.error
    if(result.status!==0)throw new Error(result.stderr||'Batch conversion failed')
    process.stdout.write(result.stdout)
  }
  process.exit(0)
}
const id=option('--id'),source=path.resolve(option('--source')||''),ffmpeg=option('--ffmpeg')||'ffmpeg'
const effect=option('--effect')
if(effect&&!['reverse','step-print'].includes(effect))throw new Error('Unsupported derivation')
const settingsSource=await fs.readFile(path.join(root,'src/directorSettings.ts'),'utf8')
const settingsModule=ts.transpileModule(settingsSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {DIRECTOR_MOTIONS:motions}=await import('data:text/javascript;base64,'+Buffer.from(settingsModule).toString('base64'))
if(!motions.some(motion=>motion.id===id))throw new Error('Unknown motion ID')
const realSource=await fs.realpath(source),relative=path.relative(root,realSource)
if(relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Media source must be in this workspace')
const run=commandArgs=>{
  const result=spawnSync(ffmpeg,commandArgs,{encoding:'utf8',windowsHide:true,maxBuffer:4*1024**2})
  if(result.error)throw result.error
  if(result.status!==0)throw new Error(result.stderr||'Media conversion failed')
  return result
}
const probe=spawnSync(ffmpeg,['-hide_banner','-i',realSource],{encoding:'utf8',windowsHide:true})
if(probe.error)throw probe.error
const duration=/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(probe.stderr)
const seconds=duration&&Number(duration[1])*3600+Number(duration?.[2]||0)*60+Number(duration?.[3]||0)
if(!seconds||seconds<2||seconds>6||!/Video:/.test(probe.stderr))throw new Error('Expected a decodable 2–6 second motion clip')
const out=path.join(root,'public/director-previews/motion/disy-v1')
const review=path.join(root,'artifacts/disy-motion-20261231/review')
await fs.mkdir(out,{recursive:true});await fs.mkdir(review,{recursive:true})
let renderSource=realSource
if(effect){
  const derived=path.join(root,'artifacts/disy-motion-20261231/derived')
  await fs.mkdir(derived,{recursive:true})
  renderSource=path.join(derived,`${id}.mp4`)
  run(['-hide_banner','-loglevel','error','-y','-i',realSource,'-t','4','-an','-vf',effect==='reverse'?'reverse':'fps=6,fps=24','-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',renderSource])
}
const target=path.join(out,`${id}.mp4`),poster=path.join(out,`${id}.jpg`)
run(['-hide_banner','-loglevel','error','-y','-i',renderSource,'-t','4','-an','-vf','scale=640:-2:flags=lanczos,fps=24','-c:v','libx264','-preset','medium','-crf','23','-pix_fmt','yuv420p','-movflags','+faststart',target])
run(['-hide_banner','-loglevel','error','-y','-ss','0.2','-i',target,'-frames:v','1','-q:v','2',poster])
run(['-hide_banner','-loglevel','error','-y','-i',target,'-vf','fps=1,scale=320:-2,tile=4x1','-frames:v','1','-q:v','2',path.join(review,`${id}.jpg`)])
const previous=path.join(out,'manifest.json')
let entries={}
try{entries=JSON.parse(await fs.readFile(previous,'utf8'))}catch(error){if(error.code!=='ENOENT')throw error}
const base='director-previews/motion/disy-v1'
entries[id]={poster:`${base}/${id}.jpg`,video:`${base}/${id}.mp4`}
const ordered=Object.fromEntries(motions.filter(motion=>entries[motion.id]).map(motion=>[motion.id,entries[motion.id]]))
await fs.writeFile(previous,JSON.stringify(ordered,null,2)+'\n')
await fs.writeFile(path.join(root,'src/directorMotionAssets.ts'),`/** Generated Disy camera demonstrations; files are bundled locally with the app. */\nexport const directorMotionAssets: Record<string, { poster: string; video: string }> = ${JSON.stringify(ordered,null,2)}\n`)
console.log(JSON.stringify({id,seconds,source:renderSource,effect,video:target,poster,review:path.join(review,`${id}.jpg`),bytes:(await fs.stat(target)).size}))
