import { lazy, Suspense } from 'react'
const Preview=lazy(()=>import('./DirectorMotionPreview'))

export function DirectorMotionTile({id,active}:{id:string;active:boolean}) {
  return <><svg className="director-motion-poster" viewBox="0 0 240 150" aria-hidden="true">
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
  </svg>{active&&<Suspense fallback={null}><Preview motionId={id}/></Suspense>}</>
}
