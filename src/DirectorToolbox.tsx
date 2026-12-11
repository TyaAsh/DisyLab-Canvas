import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Aperture, Check, ChevronDown, ChevronLeft, ChevronRight, Film, Maximize2, Minimize2, Palette, RotateCcw, X } from 'lucide-react'
import { CAMERA_OPTIONS, DIRECTOR_MOTIONS, DIRECTOR_STYLES, normalizeDirectorSettings, removeDirectorSetting, type CameraSettings, type DirectorSettings } from './directorSettings'
import { CameraOptionWheel } from './CameraOptionWheel'
import { AnimatePresence, motion as animated, useReducedMotion } from 'framer-motion'
import { DirectorMotionTile } from './DirectorMotionTile'
import { carouselWheelStep, wheelPixels } from './wheelGesture'
const styleImage=(id:string)=>`${import.meta.env.BASE_URL}director-previews/${id}.jpg${id==='3d-animation'?'?v=4':id==='digital-realism-comic'?'?v=3':''}`

export function DirectorCameraIcon({size=26,part='body'}:{size?:number;part?:keyof CameraSettings|'body'}) {
  const id=useId().replace(/:/g,'')
  return <svg width={size} height={size} viewBox="0 0 64 48" fill="none" aria-hidden="true">
    <defs><linearGradient id={`${id}body`} x2="0" y2="48" gradientUnits="userSpaceOnUse"><stop stopColor="#bdc6cb"/><stop offset=".35" stopColor="#657078"/><stop offset=".5" stopColor="#303a41"/><stop offset="1" stopColor="#7f8a91"/></linearGradient><radialGradient id={`${id}glass`}><stop stopColor="#455f66"/><stop offset=".45" stopColor="#182e37"/><stop offset=".7" stopColor="#6e8990"/><stop offset=".8" stopColor="#1b292f"/><stop offset="1" stopColor="#9aa7ac"/></radialGradient></defs>
    {part==='body'&&<><path d="M5 14Q5 11 9 11H20L24 5H40L44 11H56Q60 11 60 15V40Q60 44 56 44H9Q5 44 5 40Z" fill={`url(#${id}body)`} stroke="#c8cfd0" strokeWidth=".8"/><path d="M8 20H57V37H8Z" fill="#232c31"/><path d="M9 8H17V12H9Z" fill="#66747c"/><path d="M46 8H53V12H46Z" fill="#7e8c94"/></>}
    {part==='lens'&&<rect x="16" y="5" width="32" height="39" rx="9" fill={`url(#${id}body)`} stroke="#b6c0c4"/>}
    <circle cx="33" cy="27" r={part==='focal'?18:16} fill="#28333a" stroke="#a7b1b8" strokeWidth="2"/>
    <circle cx="33" cy="27" r="12" fill={`url(#${id}glass)`} stroke="#677c83"/>
    {part==='aperture'?<path d="M33 18L41 22L41 31L33 36L25 31L25 22Z" stroke="#a0b3b7" strokeWidth="2"/>:<><circle cx="33" cy="27" r="6" fill="#101e28"/><path d="M28 22Q31 19 35 21" stroke="#b0d8de" strokeWidth="2" strokeLinecap="round"/></>}
    {part==='body'&&<circle cx="51" cy="17" r="2" fill="#c5d2cd"/>}
  </svg>
}

function CameraPreview({value,axis}:{value:CameraSettings;axis:keyof CameraSettings}) {
  const key=([axis,...Object.keys(CAMERA_OPTIONS)] as (keyof CameraSettings)[]).find(key=>value[key]&&value[key]!=='auto')
  const option=key&&CAMERA_OPTIONS[key].find(option=>option.id===value[key])
  const requested=`${import.meta.env.BASE_URL}director-previews/camera/${key&&option?`${key}-${option.id}`:'base'}.jpg${key==='lens'&&['spherical','anamorphic','macro'].includes(option?.id??'')?'?v=3':''}`
  const [visible,setVisible]=useState(requested)
  useEffect(()=>{let active=true;const image=new Image();image.onload=()=>{if(active)setVisible(requested)};image.src=requested;return()=>{active=false;image.onload=null}},[requested])
  return <figure className="director-camera-preview"><img key={visible} className="director-camera-generated" src={visible} alt={`${option?.name??'自动'}摄影示例`}/><figcaption><span>{option?.name??'自动'}</span></figcaption></figure>
}

type Tool='camera'|'style'|'motion'
function ToolDialog({tool,settings,onClose,onApply}:{tool:Tool;settings:DirectorSettings;onClose:()=>void;onApply:(value:DirectorSettings)=>void}) {
  const [draft,setDraft]=useState(()=>normalizeDirectorSettings(tool==='style'&&!settings.styleId?{...settings,styleId:DIRECTOR_STYLES[0].id}:settings))
  const [previewing,setPreviewing]=useState<string>()
  const [cameraAxis,setCameraAxis]=useState<keyof CameraSettings>('lens')
  const reduceMotion=useReducedMotion()
  const ref=useRef<HTMLDialogElement>(null),titleId=useId()
  const carouselRef=useRef<HTMLDivElement>(null)
  useEffect(()=>{const dialog=ref.current;if(!dialog)return;dialog.showModal();return()=>dialog.close()},[])
  const styleIndex=Math.max(0,DIRECTOR_STYLES.findIndex(style=>style.id===draft.styleId))
  const chooseStyle=(index:number)=>setDraft(current=>({...current,styleId:DIRECTOR_STYLES[(index+DIRECTOR_STYLES.length)%DIRECTOR_STYLES.length].id}))
  useEffect(()=>{
    if(tool!=='style')return
    const carousel=carouselRef.current
    const gesture={amount:0,lastEvent:-Infinity,lastStep:-Infinity}
    const wheel=(event:WheelEvent)=>{
      if(event.ctrlKey)return
      event.preventDefault();event.stopPropagation()
      const delta=Math.abs(event.deltaX)>Math.abs(event.deltaY)?event.deltaX:event.deltaY
      const step=carouselWheelStep(gesture,wheelPixels(delta,event.deltaMode,320),performance.now())
      if(step)setDraft(current=>{
        const index=Math.max(0,DIRECTOR_STYLES.findIndex(style=>style.id===current.styleId))
        return {...current,styleId:DIRECTOR_STYLES[(index+step+DIRECTOR_STYLES.length)%DIRECTOR_STYLES.length].id}
      })
    }
    carousel?.addEventListener('wheel',wheel,{passive:false})
    return()=>carousel?.removeEventListener('wheel',wheel)
  },[tool])
  const apply=()=>{onApply(normalizeDirectorSettings(draft));onClose()}
  return createPortal(<dialog ref={ref} className={`director-dialog director-dialog-${tool}`} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();event.stopPropagation();onClose()}} onKeyDown={event=>event.stopPropagation()} onPointerDown={event=>{event.stopPropagation();if(event.target===event.currentTarget){const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)onClose()}}}>
    <header><h2 id={titleId}>{tool==='camera'?'相机':tool==='style'?'风格':'运镜'}</h2><div><button type="button" className="director-reset" onClick={()=>setDraft(current=>({...current,...(tool==='camera'?{camera:undefined}:tool==='style'?{styleId:undefined}:{motionId:undefined})}))}><RotateCcw size={13}/>全部重置</button><button type="button" className="director-icon-button" aria-label="关闭工具" onClick={onClose}><X size={18}/></button></div></header>
    <div className="director-dialog-content">
    {tool==='camera'&&<><CameraPreview value={draft.camera??{}} axis={cameraAxis}/><div className="director-camera-options">{(Object.keys(CAMERA_OPTIONS) as (keyof CameraSettings)[]).map(key=><CameraOptionWheel key={key} label={{lens:'镜头',focal:'焦距',aperture:'光圈'}[key]} value={draft.camera?.[key]??'auto'} options={CAMERA_OPTIONS[key]} icon={()=> <DirectorCameraIcon size={46} part={key}/>} onChange={id=>{setCameraAxis(key);setDraft(current=>({...current,camera:{...current.camera,[key]:id}}))}}/>)}</div></>}
    {tool==='style'&&<><div ref={carouselRef} className="director-style-carousel" aria-roledescription="轮播" aria-label="风格预览，可使用滚轮左右切换" onKeyDown={event=>{if(event.key==='ArrowLeft'){event.preventDefault();chooseStyle(styleIndex-1)}if(event.key==='ArrowRight'){event.preventDefault();chooseStyle(styleIndex+1)}}}>
      {[-2,-1,0,1,2].map(offset=>{const index=(styleIndex+offset+DIRECTOR_STYLES.length)%DIRECTOR_STYLES.length,style=DIRECTOR_STYLES[index];return <animated.button type="button" key={style.id} initial={false} animate={{x:`${offset*21}%`,scale:offset===0?1:.86,rotateY:offset===0?0:offset<0?24:-24,opacity:Math.abs(offset)>1?0:offset===0?1:.36}} transition={{duration:reduceMotion?0:.34,ease:[.22,1,.36,1]}} style={{zIndex:offset===0?3:1,pointerEvents:Math.abs(offset)>1?'none':'auto'}} className={`director-style-slide ${offset===0?'is-current':offset<0?'is-previous':'is-next'}`} aria-label={`预览${style.name}`} aria-hidden={Math.abs(offset)>1} tabIndex={offset===0?0:-1} onClick={()=>chooseStyle(index)}><img src={styleImage(style.id)} alt={style.name}/></animated.button>})}
    </div><div className="director-style-caption"><strong>{DIRECTOR_STYLES[styleIndex].name}</strong><p>{DIRECTOR_STYLES[styleIndex].guide}</p></div><div className="director-style-pagination"><button type="button" className="director-icon-button" aria-label="上一个风格" onClick={()=>chooseStyle(styleIndex-1)}><ChevronLeft size={17}/></button><div role="group" aria-label="选择风格">{DIRECTOR_STYLES.map((style,index)=><button type="button" key={style.id} aria-label={style.name} aria-pressed={draft.styleId===style.id} className={index===styleIndex?'is-current':''} onClick={()=>chooseStyle(index)}/>)}</div><button type="button" className="director-icon-button" aria-label="下一个风格" onClick={()=>chooseStyle(styleIndex+1)}><ChevronRight size={17}/></button></div></>}
    {tool==='motion'&&<><p className="director-dialog-hint">悬停预览运镜，点击选择；触屏可点按预览。</p><div className="director-motion-grid">{DIRECTOR_MOTIONS.map(motion=><button type="button" key={motion.id} aria-pressed={draft.motionId===motion.id} title={motion.guide} onPointerEnter={event=>{if(event.pointerType!=='touch')setPreviewing(motion.id)}} onPointerLeave={event=>{if(event.pointerType!=='touch')setPreviewing(current=>current===motion.id?undefined:current)}} onFocus={()=>setPreviewing(motion.id)} onBlur={()=>setPreviewing(current=>current===motion.id?undefined:current)} onClick={()=>{setDraft(current=>({...current,motionId:motion.id}));setPreviewing(motion.id)}}><span className="director-motion-thumbnail"><DirectorMotionTile id={motion.id} active={previewing===motion.id}/>{draft.motionId===motion.id&&<i><Check size={13}/></i>}</span><span>{motion.name}</span></button>)}</div></>}
    </div><footer><span>{tool==='camera'?'':tool==='style'?(draft.styleId?'已选择风格':'未应用风格'):DIRECTOR_MOTIONS.find(motion=>motion.id===draft.motionId)?.name??'未应用运镜'}</span><button type="button" className="director-confirm" onClick={apply}>确认</button></footer>
  </dialog>,document.body)
}

export function DirectorControls({kind,value,onChange,expanded,onExpand}:{kind:'image'|'video';value?:DirectorSettings;onChange:(settings:DirectorSettings)=>void;expanded:boolean;onExpand:()=>void}) {
  const [showTools,setShowTools]=useState(false),[tool,setTool]=useState<Tool>()
  const reduceMotion=useReducedMotion()
  const settings=normalizeDirectorSettings(value),style=DIRECTOR_STYLES.find(item=>item.id===settings.styleId),motion=DIRECTOR_MOTIONS.find(item=>item.id===settings.motionId)
  const cameraLabel=Object.entries(settings.camera??{}).map(([key,id])=>CAMERA_OPTIONS[key as keyof CameraSettings].find(option=>option.id===id)?.name).filter(Boolean).join(' · ')
  const chips=[
    ...(kind==='image'&&cameraLabel?[{tool:'camera' as const,label:cameraLabel,Icon:Aperture,name:'相机参数'}]:[]),
    ...(style?[{tool:'style' as const,label:style.name,Icon:Palette,name:'风格'}]:[]),
    ...(kind==='video'&&motion?[{tool:'motion' as const,label:motion.name,Icon:Film,name:'运镜'}]:[]),
  ]
  return <div className="director-controls" onPointerDown={event=>event.stopPropagation()}>
    <div className="director-editor-heading"><div className="director-selected-settings">{chips.map(({tool,label,Icon,name})=><span className="director-setting-chip" key={tool}>
      <button type="button" className="director-setting-open" title={label} onClick={()=>setTool(tool)}><Icon size={12}/><span>{label}</span></button>
      <button type="button" className="director-setting-remove" aria-label={`移除${name}：${label}`} title={`移除${name}`} onClick={event=>{event.stopPropagation();onChange(removeDirectorSetting(settings,tool))}}><X size={10}/></button>
    </span>)}
    </div><AnimatePresence initial={false}>{showTools&&<animated.div className="director-tool-row" role="toolbar" aria-label="创作工具" initial={{width:0,opacity:0}} animate={{width:'auto',opacity:1}} exit={{width:0,opacity:0}} transition={{duration:reduceMotion?0:.28,ease:[.22,1,.36,1]}}>{kind==='image'&&<button type="button" title="相机" onClick={()=>setTool('camera')}><DirectorCameraIcon size={20}/><span>相机</span></button>}<button type="button" title="风格" onClick={()=>setTool('style')}><Palette size={16}/><span>风格</span></button>{kind==='video'&&<button type="button" title="运镜" onClick={()=>setTool('motion')}><Film size={16}/><span>运镜</span></button>}</animated.div>}</AnimatePresence><div className="director-heading-actions"><button type="button" className={`director-toolbox-trigger ${showTools?'is-active':''}`} aria-label="工具箱" title="工具箱" aria-expanded={showTools} onClick={()=>setShowTools(current=>!current)}><DirectorCameraIcon size={25}/><ChevronDown size={11}/></button><button type="button" className="director-icon-button" aria-label={expanded?'收起填写区域':'放大填写区域'} title={expanded?'收起填写区域':'放大填写区域'} onClick={onExpand}>{expanded?<Minimize2 size={15}/>:<Maximize2 size={15}/>}</button></div></div>

    {tool&&<ToolDialog key={tool} tool={tool} settings={settings} onClose={()=>setTool(undefined)} onApply={onChange}/>}
  </div>
}
