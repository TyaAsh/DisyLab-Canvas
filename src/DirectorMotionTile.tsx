import { lazy, Suspense } from 'react'
const Preview=lazy(()=>import('./DirectorMotionPreview'))

export function DirectorMotionTile({id,active}:{id:string;active:boolean}) {
  return <><svg className="director-motion-poster" viewBox="0 0 240 150" aria-hidden="true"><rect width="240" height="150" fill="#d2d9d1"/><path d="M0 60H240V150H0Z" fill="#8d9d82"/><path d="M112 62H128L193 150H47Z" fill="#c4beac"/>{[0,1,2,3].map(i=><g key={i} transform={`translate(${i*15},${i*10}) scale(${1-i*.13})`} opacity={1-i*.12}><path d="M30 20L6 100H54Z M210 20L186 100H234Z" fill="#627d65"/><path d="M28 95H32V135H28Z M208 95H212V135H208Z" fill="#6c6050"/></g>)}<g transform={id==='bullet-time'?'rotate(-12 120 105)':''}><path d="M102 58H138V112H102Z" fill="#a25c47"/><circle cx="120" cy="45" r="13" fill="#d5b896"/><path d="M107 110H117V145H107Z M123 110H133V145H123Z" fill="#303c36"/></g>{id==='bullet-time'&&<g fill="none" stroke="#fff" strokeWidth="2" opacity=".8"><ellipse cx="120" cy="88" rx="48" ry="14"/><path d="M158 76L168 85L158 90"/></g>}</svg>{active&&<Suspense fallback={null}><Preview motionId={id}/></Suspense>}</>
}
