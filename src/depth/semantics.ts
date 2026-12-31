import { metacodes, type MetaDimension } from '../shared/metacodes'
import type { Fact, projectFacts } from './knowledge'

export type Tags = { [D in MetaDimension]: (typeof metacodes)[D][number] }
export type Facet = { dimension: MetaDimension | 'off'; value: string | null }
export const resetFacet: Facet = {dimension:'off', value:null}

// Original source terms are input aliases only. Never turn an unbound label into an edge.
export const aliases = {
  action:['entity','action'], activity:['entity','activity'], aim:['role','goal'],
  argument:['role','argument'], catalyst:['relation','triggers'], closed:['status','closed'],
  con:['relation','opposes'], decision:['role','decision'], event:['entity','event'],
  example:['role','example'], experience:['role','observation'], feedback:['role','feedback'],
  'future dev':['status','future'], 'good practice':['role','practice'], group:['entity','group'],
  idea:['role','idea'], implication:['relation','implies'], insight:['role','insight'],
  intention:['role','intent'], knowledge:['role','claim'], list:['entity','collection'],
  location:['entity','location'], media:['entity','asset'], metamap:['entity','map'],
  model:['entity','model'], need:['role','need'], note:['entity','note'],
  'open issue':['status','open'], opportunity:['role','opportunity'], person:['entity','person'],
  perspective:['role','perspective'], platform:['entity','platform'], pro:['relation','supports'],
  problem:['role','problem'], process:['entity','process'], project:['entity','project'],
  question:['role','question'], reference:['relation','cites'], research:['role','research'],
  resource:['entity','resource'], role:['relation','acts_as'], status:['status','unknown'],
  story:['role','narrative'], subject:['entity','topic'], task:['entity','task'],
  tool:['entity','tool'], trajectory:['entity','trajectory'], wildcard:['role','unclassified'],
} as const satisfies Record<string,{[K in MetaDimension]: readonly [K, Tags[K]]}[MetaDimension]>

export function classify(r: Fact): Tags {
  const source = !!r.source.trim()
  const linked = source && r.related?.some(id=>id.startsWith('project:') && id!==r.project)
  const base: Tags = {
    entity: r.kind==='change' ? 'event' : r.kind==='dependency' ? 'project' : r.kind==='task' ? 'task' : 'note',
    role: r.kind==='decision' ? 'decision' : r.kind==='intake' && r.open===true ? 'idea' : r.kind==='research' ? 'research'
      : r.kind==='conflict' ? 'problem' : r.kind==='change' ? 'observation' : r.kind==='principle' ? 'claim' : 'unclassified',
    status: r.open===true ? 'open' : 'unknown',
    relation: linked ? (r.kind==='dependency' ? 'depends_on' : 'references') : 'unknown',
    evidence: !source ? 'unknown' : r.kind==='change' ? 'direct' :
      r.kind==='intake' && r.open ? 'proposed' : 'documented',
  }
  const labels = (r.labels ?? []).map(label=>label.trim().toLowerCase())
  // Interpret entity and role before lifecycle labels, regardless of source order.
  for (const key of labels.sort((a,b)=>Number(['closed','open issue'].includes(a))-Number(['closed','open issue'].includes(b)))) {
    if (!Object.prototype.hasOwnProperty.call(aliases,key)) continue
    const [axis,value] = aliases[key as keyof typeof aliases]
    if (axis==='relation' && !linked) {
      if(key==='pro'||key==='con') base.role='argument'
      continue
    }
    if (axis==='status' && (r.open !== undefined || (value==='closed'||value==='open') &&
        !(r.kind==='task'||base.role==='question'))) continue
    Object.assign(base,{[axis]:value})
  }
  if (source && base.status==='unknown' && r.kind==='note' && !/шаблон|template/i.test(r.excerpt)) {
    const asserted = /(?:^|[|:])\s*работает\s*(?:[.|]|$)/iu.test(r.excerpt)
    const planned = /(?:^|[|:])\s*спека\s*(?:[;.|]|$)/iu.test(r.excerpt)
    if (asserted !== planned) base.status=asserted?'reported_working':'specified'
  }
  if (r.kind==='principle' && r.draft) base.status='draft'
  return base
}

export function sliceFacts(input: ReturnType<typeof projectFacts>, facet:Facet) {
  const {dimension,value}=facet
  const counts:Record<string,number>={}
  const tags=new Map<string,Tags>()
  const records=input.records.filter(r=>{
    const codes=classify(r)
    tags.set(r.id,codes)
    if (dimension==='off') return true
    const group=codes[dimension]
    counts[group]=(counts[group]??0)+1
    return !value || value===group
  })
  const ids=new Set(records.flatMap(r=>[r.project,...r.related??[]]).filter(id=>input.ids.has(id)))
  return {...input,records,ids,counts,tags}
}
