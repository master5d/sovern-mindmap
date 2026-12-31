import type { Snapshot, Entity, Link } from '../lab/geometry'
import type { HistoryData } from './history'

const machines = ['edge-1','compute-1','compute-2','archive','spare','desk','region-a','region-b','sandbox','sandbox-gpu']
const projects = ['Atlas','Compass','Canvas','Library','Planner','Calendar','Sketch','Journal','Charts','City','Weather','Harbor','Forest','Trail','Museum','Lighthouse','Transit','Market','Explorer','Gallery','Routes','Clouds','Waves','Horizon']
const placements: [string,string|null][] = [
  ['Demo Gateway','edge-1'], ['Dashboard','edge-1'], ['Map index','edge-1'],
  ['Renderer','compute-1'], ['Captioning','compute-1'], ['Search','compute-2'],
  ['Tile server','region-a'], ['Translation','region-b'], ['Thumbnails','sandbox-gpu'],
  ['Editor','desk'], ['Experimental',null],
]
export function demoHistory():HistoryData {
  return {origins:[],frames:Array.from({length:6},(_,step)=>({
    at: Date.UTC(2024,step,1)/1000, rev:'sample-'+(step+1),
    projects:projects.slice(0,(step+1)*4),
    machines:step ? machines : null,
    workloads:step ? placements.filter(([name])=>name!=='Map index'||step>=4)
      .map(([name,host])=>({name,host:name==='Captioning'&&step<3?'edge-1':host})) : null,
  }))}
}

export function demo():Snapshot {
  const source='Demo · synthetic data'
  const nodes:Entity[]=[]
  const edges:Link[]=[]
  for (const label of machines) nodes.push({id:'machine:'+label,label,group:'machine',layer:0,source})
  for(const [label,host] of placements){
    const id='workload:'+label
    nodes.push({id,label,group:'workload',layer:1,source,
      targetHost:label==='Map index'?'machine:compute-2':host?'machine:'+host:undefined})
    if(host) edges.push({from:id,to:'machine:'+host,kind:'runs-on',source})
  }
  projects.forEach((label,i)=>{
    const id='project:'+label.toLowerCase()
    nodes.push({id,label,layer:2,group:i<2?'core':i%4===0?'spike':'product',source})
    edges.push({from:id,to:'workload:'+placements[i%placements.length][0],kind:'uses',source})
    if(i) edges.push({from:id,to:'project:'+projects[Math.floor((i-1)/3)].toLowerCase(),kind:'uses',source:label+(label==='Canvas'?'/src':'')+'/main.ts:1'})
  })
  return {nodes,edges,timestamp:String(Date.UTC(2024,5,1)),notes:['Демонстрация. Граф, история и метрики синтетические.'],totalProjects:projects.length}
}
