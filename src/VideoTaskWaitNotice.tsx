import {useEffect,useState} from 'react'
import {Clock3,ChevronDown} from 'lucide-react'
import {VIDEO_WAIT_WARNING_MS,videoWaitMessage} from './videoTaskWait'
import './media-nodes.css'
export type VideoTaskWaitState = {submittedAt?:string;resultUrl?:string;consoleUrl?:string;taskId?:string}
export function VideoTaskWaitNotice({submittedAt,resultUrl,consoleUrl,taskId}:VideoTaskWaitState) {
 const [now,setNow]=useState(Date.now)
 useEffect(()=>{setNow(Date.now());const time=Date.parse(submittedAt||'');if(!Number.isFinite(time))return;const timer=setTimeout(()=>setNow(Date.now()),Math.max(0,time+VIDEO_WAIT_WARNING_MS-Date.now()));return()=>clearTimeout(timer)},[submittedAt])
 const message=videoWaitMessage(submittedAt,!!resultUrl,now)
 if(!message)return null
 return <aside className="video-task-wait-notice nodrag nowheel" onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}><div className="video-task-wait-line"><Clock3 size={13} aria-hidden="true"/><span role="status">{resultUrl?'视频已生成，正在保存':'生成用时较长，原任务仍在处理中'}</span>{consoleUrl&&<a href={consoleUrl} target="_blank" rel="noreferrer">查看任务</a>}</div><details><summary>等待说明<ChevronDown size={12} aria-hidden="true"/></summary><p>{message}</p>{taskId&&<small>任务编号：<code>{taskId}</code></small>}{resultUrl&&<a href={resultUrl} target="_blank" rel="noreferrer">下载厂商原视频</a>}</details></aside>
}
