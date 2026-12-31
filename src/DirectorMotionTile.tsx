import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { directorMotionAssets } from './directorMotionAssets'
const Preview=lazy(()=>import('./DirectorMotionPreview'))

function MotionClip({src,onError}:{src:string;onError:()=>void}) {
  const ref=useRef<HTMLVideoElement>(null)
  useEffect(()=>{
    const video=ref.current
    if(!video)return
    // Effects can restart on the same DOM node after a refresh or Strict Mode
    // cleanup; restore the source that cleanup released before playing again.
    if(video.getAttribute('src')!==src)video.src=src
    let visible=true,disposed=false
    const sync=()=>{
      if(disposed||document.hidden||!visible)video.pause()
      else {video.muted=true;void video.play().catch(()=>{/* The poster stays visible if autoplay is unavailable. */})}
    }
    const observer=new IntersectionObserver(entries=>{visible=entries.some(entry=>entry.isIntersecting);sync()})
    observer.observe(video)
    document.addEventListener('visibilitychange',sync)
    sync()
    return()=>{disposed=true;observer.disconnect();document.removeEventListener('visibilitychange',sync);video.pause();video.removeAttribute('src');video.load()}
  },[src])
  return <video ref={ref} className="director-motion-video" src={src} muted loop playsInline preload="auto" onError={onError} aria-hidden="true"/>
}

export function DirectorMotionTile({id,active}:{id:string;active:boolean}) {
  const asset=directorMotionAssets[id],reduced=useReducedMotion()
  const [failedPoster,setFailedPoster]=useState<string>(),[failedVideo,setFailedVideo]=useState<string>()
  const poster=asset&&failedPoster!==asset.poster,video=poster&&failedVideo!==asset.video
  const base=import.meta.env.BASE_URL
  return <>
    {poster?<img className="director-motion-poster" src={`${base}${asset.poster}`} alt="" loading="lazy" decoding="async" onError={()=>setFailedPoster(asset.poster)}/>:<LocalMotionPoster id={id}/>}
    {active&&!reduced&&(video?<MotionClip key={id} src={`${base}${asset.video}`} onError={()=>setFailedVideo(asset.video)}/>:<Suspense fallback={null}><Preview motionId={id}/></Suspense>)}
  </>
}

function LocalMotionPoster({id}:{id:string}) {
  return <svg className="director-motion-poster" viewBox="0 0 240 150" aria-hidden="true">
    <g transform={id==='gimbal-spin'?'rotate(24 120 75) translate(-36 -22.5) scale(1.3)':''}>
      <rect x="-80" y="-100" width="400" height="350" fill="#d2d9d1"/>
      <path d="M-80 60H320V250H-80Z" fill="#8d9d82"/><path d="M112 62H128L193 150H47Z" fill="#c4beac"/>
      {[0,1,2,3].map(i=><g key={i} transform={`translate(${i*15},${i*10}) scale(${1-i*.13})`} opacity={1-i*.12}>
        <path d="M30 20L6 100H54Z M210 20L186 100H234Z" fill="#627d65"/><path d="M28 95H32V135H28Z M208 95H212V135H208Z" fill="#6c6050"/>
      </g>)}
      <g transform={id==='bullet-time'?'rotate(-12 120 105)':''}>
        <path d="M102 58H138V112H102Z" fill="#a25c47"/><circle cx="120" cy="45" r="13" fill="#d5b896"/><path d="M107 110H117V145H107Z M123 110H133V145H123Z" fill="#303c36"/>
      </g>
    </g>
    {id==='gimbal-spin'&&<g fill="none" stroke="#fff" strokeWidth="3" opacity=".9"><path d="M83 35A49 49 0 0 1 165 56M157 42L166 57L149 58M157 119A49 49 0 0 1 75 98M83 112L74 97L91 96"/></g>}
    {id==='bullet-time'&&<g fill="none" stroke="#fff" strokeWidth="2" opacity=".8"><ellipse cx="120" cy="88" rx="48" ry="14"/><path d="M158 76L168 85L158 90"/></g>}
  </svg>
}
