import { useState, type ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import { AgentSelect } from './skill-ui/AgentSelect'

export function AssetVocabularySelect({label,value,options,icon,disabled,onChange}:{label:string;value:string;options:{value:string;label:string}[];icon:ReactNode;disabled:boolean;onChange:(value:string)=>void}) {
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState('')
  const commit=()=>{const text=draft.trim();if(!text)return;onChange(text);setEditing(false);setDraft('')}
  return <div className="asset-vocabulary-field"><label>{label}</label><AgentSelect className="asset-details-select" variant="floating" minMenuWidth={180} disabled={disabled} icon={icon} placeholder={`选择${label}`} ariaLabel={label} value={value}
    options={[...options,...(options.some(option=>option.value===value)?[]:[{value,label:value}]),{value:'__custom__',label:'自定义…'}]}
    onChange={next=>{if(next==='__custom__'){setDraft('');setEditing(true)}else{onChange(next);setEditing(false)}}}/>
    {editing&&<form className="asset-vocabulary-custom" onSubmit={event=>{event.preventDefault();commit()}}><input autoFocus aria-label={`自定义${label}`} maxLength={40} value={draft} placeholder={`输入${label}`} disabled={disabled} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Escape')setEditing(false)}}/><button type="submit" disabled={disabled||!draft.trim()} aria-label={`确认${label}`}><Check size={14}/></button><button type="button" aria-label={`取消自定义${label}`} onClick={()=>setEditing(false)}><X size={14}/></button></form>}
  </div>
}
