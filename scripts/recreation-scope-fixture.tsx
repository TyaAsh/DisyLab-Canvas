import {useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {VideoRecreationDialog,type VideoRecreationHandle} from '../src/VideoRecreationDialog'
import {emptyRecreationDraft,type RecreationDraft} from '../src/videoRecreation'
import {currentRecreationSession,recreationScopeKey,storeRecreationSession,sameRecreationScope,type RecreationOrigin} from '../src/videoRecreationSessions'
import '../src/styles.css'
import '../src/theme-custom.css'
type Session={id:string;origin:RecreationOrigin;initial:RecreationDraft}
const origins=[{projectId:'项目A',canvasId:'画布1'},{projectId:'项目A',canvasId:'画布2'},{projectId:'项目B',canvasId:'画布1'}]
const checkpoints=new Map<string,RecreationDraft>(),stats={started:0,completed:0,aborted:0}
function Fixture(){
 const [origin,setOrigin]=useState(origins[0]),[sessions,setSessions]=useState<Session[]>([]),[report,setReport]=useState('')
 const handles=useRef(new Map<string,VideoRecreationHandle>())
 const open=()=>{const current=currentRecreationSession(sessions,origin);if(current){handles.current.get(recreationScopeKey(origin))?.reveal();return}const initial=checkpoints.get(recreationScopeKey(origin))||{...emptyRecreationDraft(),source:{name:'本地样片',url:`${location.origin}/.local/acceptance-clip.webm`},textModelKey:'text',imageModelKey:'image',videoModelKey:'video'};setSessions(current=>storeRecreationSession(current,{id:recreationScopeKey(origin),origin,initial}))}
 return <><div style={{padding:24,maxWidth:550,display:'flex',gap:12,flexWrap:'wrap'}}>{origins.map(value=><button key={recreationScopeKey(value)} onClick={()=>setOrigin(value)}>{value.projectId} / {value.canvasId}</button>)}<button onClick={open}>打开当前画布复刻</button><button onClick={()=>setReport(JSON.stringify({stats,checkpoints:Array.from(checkpoints.entries()).map(([scope,draft])=>({scope,brief:draft.brief,hasPlan:Boolean(draft.plan)}))}))}>查看隔离状态</button><output>{report}</output></div>{sessions.map(session=><VideoRecreationDialog key={session.id} ref={handle=>{if(handle)handles.current.set(recreationScopeKey(session.origin),handle);else handles.current.delete(recreationScopeKey(session.origin))}} active={sameRecreationScope(session.origin,origin)} initial={session.initial}
 textModels={[{key:'text',name:'本地分析',settings:{baseUrl:'http://127.0.0.1:5175/__recreation_fixture/v1',apiKey:'fixture',model:'fixture'}}]}
 imageModels={[{key:'image',name:'本地图像',settings:{baseUrl:'http://127.0.0.1:5175/__recreation_fixture/v1',apiKey:'fixture',model:'fixture'},maxImages:8}]}
 videoModels={[{key:'video',name:'本地视频',settings:{baseUrl:'http://127.0.0.1:5175/__recreation_fixture/v1',apiKey:'fixture',model:'fixture'},whole:{minSeconds:1,maxSeconds:30,ratios:['16:9'],resolutions:['720p'],maxImages:9,videos:1}}]}
 loadMedia={async()=>{throw Error('unused')}} saveAsset={async()=>{throw Error('unused')}}
 analyze={async(_key,_prompt,_images,signal)=>{stats.started++;await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(timer);stats.aborted++;reject(signal.reason)};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},3500);signal.addEventListener('abort',abort,{once:true})});signal.throwIfAborted();stats.completed++;const seconds=checkpoints.get(recreationScopeKey(session.origin))!.metadata!.seconds;return JSON.stringify({summary:`${session.origin.projectId} / ${session.origin.canvasId} 的方案`,preserve:'节奏',replace:'产品',shots:[{start:0,end:seconds,prompt:'完整内容',camera:'固定',caption:''}]})}}
 saveDraft={async draft=>{checkpoints.set(recreationScopeKey(session.origin),structuredClone(draft))}}
 onSettings={()=>{}} onClose={()=>setSessions(current=>current.filter(value=>value.id!==session.id))}/>)}</>
}
createRoot(document.getElementById('root')!).render(<Fixture/> )
