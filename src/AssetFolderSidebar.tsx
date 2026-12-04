import { useState } from 'react'
import { ArrowDown, ArrowUp, Check, FileImage, Folder, Library, MoreHorizontal, Plus, X } from 'lucide-react'
import type { AssetFolder } from './assetOrganization'

type Props = {
  folders: readonly AssetFolder[]
  assets: readonly { id:string; folderId?:string|null }[]
  activeId:string
  creating:boolean
  onCreating:(value:boolean)=>void
  onSelect:(id:string)=>void
  onCreate:(name:string)=>boolean
  onRename:(id:string,name:string)=>boolean
  onRemove:(id:string)=>Promise<boolean>
  onReorder:(id:string,direction:-1|1)=>void
  onMoveAsset:(id:string,folderId:string|null)=>void
}

export function AssetFolderSidebar(props:Props) {
  const [editing,setEditing] = useState<string>()
  const [name,setName] = useState('')
  const [removing,setRemoving] = useState<string>()
  const [busy,setBusy] = useState(false)
  const drop = (event:React.DragEvent,folderId:string|null) => {
    event.preventDefault(); event.stopPropagation()
    const id=event.dataTransfer.getData('application/x-disy-asset')
    if(id)props.onMoveAsset(id,folderId)
  }
  const editor = (id?:string) => <form className="asset-folder-create" onSubmit={event=>{
    event.preventDefault()
    if(id ? props.onRename(id,name) : props.onCreate(name)){setName('');setEditing(undefined);props.onCreating(false)}
  }}><input autoFocus aria-label={id?'重命名文件夹':'文件夹名称'} value={name} maxLength={40} placeholder="文件夹名称" onChange={event=>setName(event.target.value)} onKeyDown={event=>{if(event.key==='Escape'){setEditing(undefined);props.onCreating(false);setName('')}}}/><button type="submit" aria-label="保存文件夹名称"><Check size={14}/></button><button type="button" aria-label="取消编辑文件夹" onClick={()=>{setEditing(undefined);props.onCreating(false);setName('')}}><X size={14}/></button></form>
  return <aside className="asset-folder-sidebar" aria-label="资产文件夹">
    <button type="button" className={props.activeId==='all'?'is-active':''} onClick={()=>props.onSelect('all')}><Library size={15}/><span>全部资产</span><small>{props.assets.length}</small></button>
    <button type="button" className={props.activeId==='unfiled'?'is-active':''} onClick={()=>props.onSelect('unfiled')} onDragOver={event=>event.preventDefault()} onDrop={event=>drop(event,null)}><FileImage size={15}/><span>未归档</span><small>{props.assets.filter(asset=>!asset.folderId || !props.folders.some(folder=>folder.id===asset.folderId)).length}</small></button>
    <div className="asset-folder-section-heading"><span>文件夹</span><button type="button" title="新建文件夹" aria-label="新建资产文件夹" onClick={()=>{setEditing(undefined);setName('');props.onCreating(true)}}><Plus size={14}/></button></div>
    {props.folders.map((folder,index)=><div key={folder.id} className="asset-folder-row">
      {editing===folder.id ? editor(folder.id) : <>
        <button type="button" className={props.activeId===folder.id?'is-active':''} onClick={()=>props.onSelect(folder.id)} onDoubleClick={()=>{setName(folder.name);setEditing(folder.id)}} onDragOver={event=>event.preventDefault()} onDrop={event=>drop(event,folder.id)}><Folder size={15}/><span>{folder.name}</span><small>{props.assets.filter(asset=>asset.folderId===folder.id).length}</small></button>
        <details className="asset-folder-actions"><summary aria-label={`管理文件夹 ${folder.name}`} title="管理文件夹"><MoreHorizontal size={15}/></summary><div role="group" aria-label={`${folder.name} 的操作`} onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open')}}>
          <button type="button" onClick={()=>{setName(folder.name);setEditing(folder.id)}}>重命名</button>
          <button type="button" disabled={index===0} onClick={()=>props.onReorder(folder.id,-1)}><ArrowUp size={13}/>上移</button>
          <button type="button" disabled={index===props.folders.length-1} onClick={()=>props.onReorder(folder.id,1)}><ArrowDown size={13}/>下移</button>
          <button type="button" onClick={()=>setRemoving(folder.id)}>移除文件夹</button>
        </div></details>
      </>}
      {removing===folder.id && <div className="asset-folder-remove" role="group" aria-label="确认移除文件夹"><p>移除“{folder.name}”？素材会保留并回到未归档。</p><button disabled={busy} onClick={()=>setRemoving(undefined)}>取消</button><button disabled={busy} onClick={async()=>{setBusy(true);try{if(await props.onRemove(folder.id))setRemoving(undefined)}finally{setBusy(false)}}}>{busy?'处理中…':'移除文件夹'}</button></div>}
    </div>)}
    {props.creating && editor()}
    {!props.folders.length && !props.creating && <p className="asset-folder-hint">按项目或用途建立文件夹，将素材拖入即可归档。</p>}
  </aside>
}
