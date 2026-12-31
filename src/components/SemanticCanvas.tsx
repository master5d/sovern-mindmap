import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useReactFlow, MarkerType, type Edge } from '@xyflow/react'
import { Filter, Link2, Plus, X } from 'lucide-react'
import { useWorkflowStore as store } from '../store/useWorkflowStore'
import { TopicBadge, TopicPicker } from './TopicPicker'
import { canvasCodes, isCanvasCode, matchesTopic, type CanvasCode } from '../shared/canvasCodes'
import './semantic-canvas.css'

type Point = {x:number; y:number}
type Picker = Point & {id?:string; label?:string; initial?:string; pos:Point}
export const TopicEditing = createContext<((id:string, at:Point)=>void)|null>(null)

export function NodeCode({id,selected,data}:{id:string;selected?:boolean;data:{metacode?:string;origin?:{board:string;node:string}}}) {
  const edit=useContext(TopicEditing)
  const badge=useRef<HTMLDivElement>(null)
  const code=data.metacode
  if (!code && !(edit && selected)) return null
  return <div ref={badge} className="node-code nodrag nopan" onDoubleClick={e=>e.stopPropagation()}
    onClick={e=>{
      e.stopPropagation()
      if (edit) edit(id,{x:e.clientX,y:e.clientY})
    }}>
    {isCanvasCode(code) ? <TopicBadge code={code} origin={data.origin} onClick={edit?()=>{
        const rect=badge.current!.getBoundingClientRect()
        edit(id,{x:rect.left,y:rect.bottom})
      }:undefined} /> :
      <button type="button" title="Assign metacode" className="assign-code"><Plus size={14}/></button>}
  </div>
}

function LinkDialog({edge,close}:{edge:Partial<Edge>;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null)
  const nodes=store(s=>s.nodes).filter(n=>n.type!=='lane')
  const [source,from]=useState(edge.source??'')
  const [target,to]=useState(edge.target??'')
  const [label,name]=useState(typeof edge.label==='string'?edge.label:'')
  const [both,toggle]=useState(edge.data?.direction==='both')
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  const valid=label.trim() && source!==target && [source,target].every(id=>nodes.some(n=>n.id===id))
  const options=nodes.map(n=><option key={n.id} value={n.id}>{n.data.label??n.id} · {n.id.slice(-8)}</option>)
  return <dialog className="synapse-dialog" ref={ref} onCancel={close} aria-label="Synapse">
    <form onSubmit={event=>{
      event.preventDefault()
      if (!valid) return
      const s=store.getState()
      if (edge.id && !s.edges.some(e=>e.id===edge.id)) return
      const arrow={type:MarkerType.ArrowClosed}
      const next:Edge={...edge,id:edge.id??crypto.randomUUID(),source,target,label:label.trim(),
        markerStart:both?arrow:undefined,markerEnd:arrow,
        data:{...edge.data,direction:both?'both':'from-to'}}
      s.setSynapse(next)
      close()
    }}>
      <strong>{edge.id?'Edit synapse':'New synapse'}</strong>
      <label>From<select aria-label="From" value={source} onChange={e=>from(e.target.value)}><option value="">Choose a topic</option>{options}</select></label>
      <label>Relation<input value={label} onChange={e=>name(e.target.value)} autoFocus maxLength={180} placeholder="e.g. argues against" /></label>
      <label>To<select aria-label="To" value={target} onChange={e=>to(e.target.value)}><option value="">Choose a topic</option>{options}</select></label>
      <label><input type="checkbox" checked={both} onChange={e=>toggle(e.target.checked)}/> Both directions</label>
      <div><button type="button" onClick={close}>Cancel</button><button disabled={!valid}>Save link</button></div>
    </form>
  </dialog>
}

export function useSemanticCanvas(enabled:boolean,board:string|null,remote?:{query:string;version:string}) {
  const {screenToFlowPosition,fitView}=useReactFlow()
  const [picker,pick]=useState<Picker>()
  const [link,connect]=useState<Partial<Edge>>()
  const [show,open]=useState(false)
  const [query,search]=useState('')
  const nodes=store(s=>s.nodes)
  const selected=store(s=>s.selectedNodeId)
  const close=()=>{pick(undefined);connect(undefined)}
  useEffect(()=>{close();open(false);search('')},[board,enabled])
  useEffect(()=>{
    if (enabled && remote) { search(remote.query);open(!!remote.query) }
  },[enabled,remote])
  function start(at:Point,id?:string) {
    const n=nodes.find(n=>n.id===id)
    if (id && (!n || n.type==='lane')) return
    pick({...at,id,label:n ? n.data.label ?? n.data.name ?? '' : undefined,initial:n?.data.metacode,pos:screenToFlowPosition(at)})
  }
  function save(label:string,metacode:CanvasCode,pinned:boolean) {
    if (!picker || !enabled || store.getState().activeBoardId!==board) return
    const s=store.getState()
    if (picker.id) {
      const node=s.nodes.find(n=>n.id===picker.id)
      if (node) s.updateNodeData(picker.id,node.type==='artifact'?{name:label,metacode}:{label,metacode})
    } else {
      const position={...picker.pos}
      const obstacles=s.nodes.filter(n=>Math.abs(n.position.x-position.x)<300).sort((a,b)=>a.position.y-b.position.y)
      for(const n of obstacles) {
        const bottom=n.position.y+Math.max(120,n.measured?.height??0)+30
        if (position.y+150>n.position.y && position.y<bottom) position.y=bottom
      }
      const id=s.addTopic(label,metacode,position)
      search('')
      requestAnimationFrame(()=>{
        const current=store.getState()
        if (current.activeBoardId===board && current.nodes.some(n=>n.id===id) && !current.labOpen)
          void fitView({padding:0.25,maxZoom:1.1})
      })
      if (pinned) {
        pick({...picker,initial:metacode,pos:{x:position.x,y:position.y+150}})
        return
      }
    }
    close()
  }
  const matching=enabled && query.trim() ? new Set(nodes.filter(n=>n.type==='lane' ||
    matchesTopic(n.data.label??n.data.name??'',n.data.metacode,query)).map(n=>n.id)) : null
  const controls=enabled && <>
    <div className="semantic-tools">
      <button title="New topic" onClick={()=>start({x:innerWidth/2,y:innerHeight/2})}><Plus size={16}/></button>
      <button title="New synapse" disabled={nodes.length<2} onClick={()=>connect({source:selected??undefined})}><Link2 size={16}/></button>
      <button title="Filter topics" aria-pressed={show} onClick={()=>{open(!show);search('')}}><Filter size={15}/></button>
      {show && <>
        <select aria-label="Filter metacode" value={canvasCodes.find(c=>query.startsWith(c+':'))??''}
          onChange={e=>search(e.target.value?e.target.value+':':'')}>
          <option value="">All types</option>
          {canvasCodes.map(c=><option key={c} value={c}>{c}</option>)}
        </select>
        <input aria-label="Search topics" placeholder="idea:keyword" value={query} onChange={e=>{store.getState().setSelectedNode(null);search(e.target.value)}} />
        <button title="Clear filter" onClick={()=>{open(false);search('')}}><X size={14}/></button>
      </>}
    </div>
    {picker && <TopicPicker key={picker.pos.x+":"+picker.pos.y} {...picker} onClose={close} onSave={save}/>}
    {link && <LinkDialog edge={link} close={close}/>}
  </>
  return {
    controls, matching, modal:!!(picker||link),
    edit:enabled?(id:string,at:Point)=>start(at,id):null,
    doubleClick:(e:React.MouseEvent)=>{
      if(enabled && (e.target as Element).classList.contains('react-flow__pane')) {
        e.preventDefault()
        e.stopPropagation()
        start({x:e.clientX,y:e.clientY})
      }
    },
    editLink:(e:React.MouseEvent,edge:Edge)=>{
      if(enabled && edge.data?.direction) {e.stopPropagation();connect(edge)}
    },
  }
}
