import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { DirectorOption } from './directorSettings'
import { advanceCameraWheel, CAMERA_WHEEL_COPIES, CAMERA_WHEEL_ROW_HEIGHT as ROW, nearestCameraWheelRow, rebaseCameraWheel, wrapCameraWheelIndex } from './cameraWheel'
import { wheelPixels } from './wheelGesture'

export function CameraOptionWheel({label,value,options,onChange,icon}:{label:string;value:string;options:readonly DirectorOption[];onChange:(id:string)=>void;icon:(id:string)=>React.ReactNode}) {
  const count=options.length,index=Math.max(0,options.findIndex(option=>option.id===value)),id=useId()
  const rootRef=useRef<HTMLElement>(null),listRef=useRef<HTMLDivElement>(null),trackRef=useRef<HTMLDivElement>(null)
  const position=useRef(count*2+index),destination=useRef(position.current),frame=useRef<number|undefined>(undefined)
  const mode=useRef<'idle'|'wheel'|'snap'>('idle'),lastInput=useRef(0),lastFrame=useRef(0)
  const current=useRef(value),change=useRef(onChange);change.current=onChange
  const drag=useRef<{y:number;startY:number;moved:boolean}|undefined>(undefined),suppressClick=useRef(0)
  const [activeRow,setActiveRow]=useState(count*2+index)
  const initialTransform=useRef(`translate3d(0,${-position.current*ROW}px,0)`),painted=useRef<number[]>([])
  const paint=(row:number)=>{
    const rebased=rebaseCameraWheel(row,count),shift=rebased-row
    destination.current+=shift;position.current=rebased
    const track=trackRef.current
    if(!track)return
    track.style.transform=`translate3d(0,${-rebased*ROW}px,0)`
    const nearby=[Math.floor(rebased)-1,Math.floor(rebased),Math.ceil(rebased),Math.ceil(rebased)+1]
    for(const previous of painted.current)if(!nearby.includes(previous)){
      const item=track.children[previous] as HTMLElement|undefined
      if(item){item.style.opacity='';item.style.scale=''}
    }
    for(const itemIndex of nearby){
      const item=track.children[itemIndex] as HTMLElement|undefined
      if(!item)continue
      const weight=Math.max(0,1-Math.abs(itemIndex-rebased))
      item.style.opacity=String(.38+.62*weight);item.style.scale=String(.87+.13*weight)
    }
    painted.current=nearby
  }
  const publish=(row:number)=>{
    setActiveRow(Math.round(row))
    const option=options[wrapCameraWheelIndex(Math.round(row),count)]
    if(option&&option.id!==current.current){current.current=option.id;change.current(option.id)}
  }
  const cancel=()=>{
    if(frame.current!==undefined)cancelAnimationFrame(frame.current)
    frame.current=undefined;mode.current='idle';destination.current=position.current
  }
  const finish=()=>{
    const row=Math.round(destination.current)
    cancel();destination.current=row;paint(row);publish(position.current)
  }
  const run=()=>{
    if(frame.current!==undefined)return
    lastFrame.current=performance.now()
    const tick=(now:number)=>{
      const elapsed=now-lastFrame.current;lastFrame.current=now
      if(mode.current==='wheel'&&now-lastInput.current>120){destination.current=Math.round(destination.current);mode.current='snap'}
      paint(advanceCameraWheel(position.current,destination.current,elapsed))
      if(mode.current==='snap'&&Math.abs(destination.current-position.current)<.002){finish();return}
      frame.current=requestAnimationFrame(tick)
    }
    frame.current=requestAnimationFrame(tick)
  }
  const selectRow=(row:number,focus=false)=>{
    if(!count)return
    const next=nearestCameraWheelRow(wrapCameraWheelIndex(Math.round(row),count),position.current,count)
    destination.current=next;mode.current='snap';publish(next)
    if(focus)listRef.current?.focus({preventScroll:true})
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)finish()
    else run()
  }
  const step=(offset:number)=>selectRow(Math.round(destination.current)+offset)
  useEffect(()=>{
    if(value===current.current)return
    current.current=value
    selectRow(nearestCameraWheelRow(index,position.current,count))
  },[value,index,count])
  const wheel=useRef<(event:WheelEvent)=>void>(()=>{}),outside=useRef<(event:PointerEvent)=>void>(()=>{})
  wheel.current=event=>{
    if(event.ctrlKey||!count)return
    event.preventDefault();event.stopPropagation()
    const pixels=wheelPixels(event.deltaY||event.deltaX,event.deltaMode)
    if(!pixels)return
    destination.current+=Math.sign(pixels)*Math.min(Math.abs(pixels),ROW)/ROW
    lastInput.current=performance.now();mode.current='wheel'
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)finish()
    else run()
  }
  outside.current=event=>{
    if(mode.current!=='idle'&&event.target instanceof Node&&!rootRef.current?.contains(event.target))finish()
  }
  useEffect(()=>{
    paint(position.current)
    const list=listRef.current,handle=(event:WheelEvent)=>wheel.current(event),flush=(event:PointerEvent)=>outside.current(event)
    list?.addEventListener('wheel',handle,{passive:false});document.addEventListener('pointerdown',flush,true)
    return()=>{list?.removeEventListener('wheel',handle);document.removeEventListener('pointerdown',flush,true);if(frame.current!==undefined)cancelAnimationFrame(frame.current)}
  },[])
  return <section ref={rootRef} className="camera-option-wheel" aria-label={label}>
    <header className="camera-wheel-heading"><button type="button" className="camera-wheel-step" aria-label={`上一个${label}`} disabled={count<2} onClick={()=>step(-1)}><ChevronUp size={14}/></button><h3>{label}</h3><button type="button" className="camera-wheel-step" aria-label={`下一个${label}`} disabled={count<2} onClick={()=>step(1)}><ChevronDown size={14}/></button></header>
    <div className="camera-wheel-window"><span className="camera-wheel-selection" aria-hidden="true"/>
      <div ref={listRef} className="camera-wheel-list" role="listbox" aria-label={`选择${label}`} tabIndex={0} aria-activedescendant={`${id}-${activeRow}`} onKeyDown={event=>{
        if(!count||!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return
        event.preventDefault();event.stopPropagation()
        if(event.key==='Home'||event.key==='End')selectRow(nearestCameraWheelRow(event.key==='Home'?0:count-1,position.current,count))
        else step(event.key==='ArrowUp'?-1:1)
      }} onPointerDown={event=>{
        if(event.button!==0)return
        cancel();drag.current={y:event.clientY,startY:event.clientY,moved:false}
      }} onPointerMove={event=>{
        const gesture=drag.current
        if(!gesture)return
        if(!gesture.moved&&Math.abs(event.clientY-gesture.startY)<3)return
        if(!gesture.moved){gesture.moved=true;event.currentTarget.setPointerCapture(event.pointerId)}
        destination.current=position.current+(gesture.y-event.clientY)/ROW;paint(destination.current);gesture.y=event.clientY
      }} onPointerUp={event=>{
        if(!drag.current)return
        if(drag.current.moved){suppressClick.current=Date.now()+250;selectRow(Math.round(position.current))}
        drag.current=undefined
        if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)
      }} onPointerCancel={()=>{drag.current=undefined;selectRow(Math.round(position.current))}} onLostPointerCapture={()=>{if(drag.current){drag.current=undefined;selectRow(Math.round(position.current))}}}>
        <div ref={trackRef} className="camera-wheel-track" style={{transform:initialTransform.current}}>
        {Array.from({length:count*CAMERA_WHEEL_COPIES},(_,row)=>{
          const optionIndex=wrapCameraWheelIndex(row,count),option=options[optionIndex]
          return <button type="button" role="option" id={`${id}-${row}`} aria-selected={row===activeRow} aria-hidden={Math.floor(row/count)!==Math.floor(activeRow/count)} aria-setsize={count} aria-posinset={optionIndex+1} tabIndex={-1} key={row} onClick={()=>{if(Date.now()>suppressClick.current)selectRow(row,true)}}>{icon(option.id)}<span>{option.name}</span></button>
        })}
        </div>
      </div>
    </div>
  </section>
}
