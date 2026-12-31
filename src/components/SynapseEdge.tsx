import { BaseEdge, useInternalNode, type EdgeProps } from '@xyflow/react'

type Box = {x:number;y:number;w:number;h:number}

function useBox(id:string):Box | undefined {
  const n=useInternalNode(id)
  if (!n?.measured.width || !n.measured.height) return
  const {width:w,height:h}=n.measured
  return {x:n.internals.positionAbsolute.x+w/2,y:n.internals.positionAbsolute.y+h/2,w,h}
}

// Clip the centre line against the node rectangle, then leave room for the arrowhead.
function endpoint(a:Box,b:Box) {
  const dx=b.x-a.x, dy=b.y-a.y
  const ratio=Math.max(Math.abs(dx)*2/a.w,Math.abs(dy)*2/a.h)
  if (!ratio) return {x:a.x,y:a.y}
  const t=1/ratio+4/Math.hypot(dx,dy)
  return {x:a.x+t*dx,y:a.y+t*dy}
}

export function SynapseEdge(e:EdgeProps) {
  const from=useBox(e.source),to=useBox(e.target)
  const a=from && to ? endpoint(from,to) : {x:e.sourceX,y:e.sourceY}
  const b=from && to ? endpoint(to,from) : {x:e.targetX,y:e.targetY}
  return <BaseEdge id={e.id} path={`M ${a.x},${a.y} L ${b.x},${b.y}`}
    label={e.label} labelX={(a.x+b.x)/2} labelY={(a.y+b.y)/2}
    labelStyle={{fontSize:13,fontWeight:600,fill:'var(--text-primary)'}}
    labelBgStyle={{fill:'var(--bg-surface)'}} labelBgPadding={[7,4]} labelBgBorderRadius={5}
    style={{strokeWidth:1.8,stroke:'var(--accent)',...e.style}}
    markerEnd={e.markerEnd} markerStart={e.markerStart} interactionWidth={22}/>
}
