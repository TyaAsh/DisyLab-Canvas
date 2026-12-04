import { useEffect, useRef, useState } from 'react'
import { BriefcaseBusiness, CircleHelp, Plus } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

export function CanvasUtilities({ onToolbox, onHelp }: { onToolbox: () => void; onHelp: () => void }) {
  const [open, setOpen] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const reduceMotion = useReducedMotion()
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return <div className="canvas-utilities" ref={host} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <AnimatePresence>{open && <motion.div id="canvas-utilities-panel" className="canvas-utilities-panel" role="group" aria-label="画布工具快捷操作"
      initial="closed" animate="open" exit="closed" variants={{ closed: {}, open: {} }}>
      {[
        { label: '文件工具箱', icon: BriefcaseBusiness, action: onToolbox, x: 0, y: -58 },
        { label: '帮助与快捷键', icon: CircleHelp, action: onHelp, x: -58, y: 0 },
      ].map(({ label, icon: Icon, action, x, y }, index) => <motion.button key={label} type="button" aria-label={label}
        variants={{ closed: { opacity: 0, x: 0, y: 0, scale: .35 }, open: { opacity: 1, x, y, scale: 1 } }}
        transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 26, delay: index * .035 }}
        onClick={() => { setOpen(false); trigger.current?.focus(); action() }}><Icon size={15} /><span>{label}</span></motion.button>)}
    </motion.div>}</AnimatePresence>
    <button ref={trigger} type="button" className="canvas-utilities-trigger" aria-label="画布工具" title="画布工具"
      aria-expanded={open} aria-controls={open ? 'canvas-utilities-panel' : undefined} onClick={() => setOpen(value => !value)}><Plus size={17} /></button>
  </div>
}
