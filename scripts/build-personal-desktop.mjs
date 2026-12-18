import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const privateFile=path.join(root,'.local/private-desktop/hfsy-bootstrap.dpapi')
await fs.access(privateFile).catch(()=>{throw new Error('缺少本机加密的私人凭据，不能构建个人安装包。')})
const ffmpeg=path.join(root,'.local/tools/ffmpeg/ffmpeg-9.1-essentials_build')
const resource={}
for(const [source,target]of [[privateFile,'private/hfsy-bootstrap.dpapi'],[path.join(ffmpeg,'bin/ffmpeg.exe'),'bin/ffmpeg.exe'],[path.join(ffmpeg,'bin/ffprobe.exe'),'bin/ffprobe.exe'],[path.join(ffmpeg,'LICENSE'),'licenses/FFmpeg-LICENSE.txt'],[path.join(ffmpeg,'README.txt'),'licenses/FFmpeg-README.txt']]){await fs.access(source);resource[path.relative(path.join(root,'src-tauri'),source).replaceAll('\\','/')]=target}
const overlay=path.join(root,'src-tauri/tauri.personal.local.json')
await fs.writeFile(overlay,JSON.stringify({bundle:{resources:resource}},null,2)+'\n')
const args=['build','--config',overlay,...process.argv.slice(2)]
const cli=path.join(root,'node_modules/@tauri-apps/cli/tauri.js')
const child=spawn(process.execPath,[cli,...args],{cwd:root,stdio:'inherit',env:process.env,windowsHide:true})
child.on('error',error=>{console.error(error.message);process.exitCode=1})
child.on('exit',code=>{process.exitCode=code??1})
