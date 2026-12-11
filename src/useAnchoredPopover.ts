import { useLayoutEffect, useRef, type RefObject } from 'react'

const openPanels = new Set<HTMLElement>()
/** Keep related child menus open, dismiss siblings, and render above clipped editors. */
export function useAnchoredPopover(open:boolean,panelRef:RefObject<HTMLElement|null>,onClose:()=>void,anchorRef?:RefObject<HTMLElement|null>) {
  const closeRef=useRef(onClose);closeRef.current=onClose
  useLayoutEffect(()=>{
    const panel=panelRef.current,anchor=anchorRef?.current??panel?.parentElement?.querySelector<HTMLElement>(':scope > button')
    if(!open||!panel||!anchor)return
    const close=()=>closeRef.current()
    const toggled=(event:Event)=>{if((event as ToggleEvent).newState==='closed')close()}
    const dismissOther=(event:Event)=>{const next=(event as CustomEvent<HTMLElement>).detail;if(next!==panel&&!panel.contains(next))close()}
    const outside=(event:PointerEvent)=>{if(!panel.contains(event.target as Node)&&!anchor.contains(event.target as Node))close()}
    // Focusing a trigger can scroll its container after the menu has opened.
    // Re-anchor native scrolling; canvas pan/zoom has its own dismissal event.
    const scroll=(event:Event)=>{if(!panel.contains(event.target as Node))place()}
    const escape=(event:KeyboardEvent)=>{
      const top=[...openPanels].filter(item=>item.isConnected&&item.matches(':popover-open')).at(-1)
      if(event.key==='Escape'&&!event.defaultPrevented&&top===panel){event.preventDefault();event.stopPropagation();close();anchor.focus({preventScroll:true})}
    }
    document.dispatchEvent(new CustomEvent('disy:popover-open',{detail:panel}))
    openPanels.add(panel)
    panel.addEventListener('toggle',toggled)
    document.addEventListener('disy:popover-open',dismissOther)
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('scroll',scroll,true)
    document.addEventListener('keydown',escape)
    document.addEventListener('disy:canvas-viewport',close)
    panel.showPopover()
    const place=()=>{
      const rect=anchor.getBoundingClientRect(),gap=8,edge=12
      const desired=panel.dataset.anchorWidth?Math.max(rect.width,Number(panel.dataset.width)||180):Number(panel.dataset.width)||350
      const width=Math.min(desired,window.innerWidth-edge*2)
      const above=rect.top-gap-edge,below=window.innerHeight-rect.bottom-gap-edge,up=above>=below
      const room=Math.max(0,Math.min(Number(panel.dataset.maxHeight)||640,window.innerHeight-edge*2,Math.max(above,below)))
      panel.style.width=width+'px';panel.style.maxHeight=room+'px'
      const left=panel.dataset.align==='start'?rect.left:rect.right-width
      panel.style.left=Math.max(edge,Math.min(left,window.innerWidth-width-edge))+'px'
      const height=panel.offsetHeight
      panel.style.top=Math.max(edge,Math.min(up?rect.top-gap-height:rect.bottom+gap,window.innerHeight-height-edge))+'px'
      panel.dataset.direction=up?'up':'down'
    }
    place();const observer=new ResizeObserver(place);observer.observe(panel)
    window.addEventListener('resize',close)
    return()=>{
      openPanels.delete(panel);observer.disconnect();panel.removeEventListener('toggle',toggled)
      document.removeEventListener('disy:popover-open',dismissOther);document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('scroll',scroll,true);document.removeEventListener('keydown',escape);document.removeEventListener('disy:canvas-viewport',close)
      window.removeEventListener('resize',close);if(panel.matches(':popover-open'))panel.hidePopover()
    }
  },[open,panelRef,anchorRef])
}
