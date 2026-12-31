import { metacodes, type MetaDimension } from '../shared/metacodes'
import { resetFacet, type Facet, type sliceFacts, type Tags } from './semantics'
import { ProjectMark } from './ProjectMark'
import { useEffect, useState } from 'react'
import { project, type Camera, type Item } from '../lab/geometry'
import type { LabLens } from '../shared/labControl'
import { parseKnowledge, sample, type Knowledge, type Fact } from './knowledge'
import { pillars } from './pillars'
import './knowledge.css'

export function useKnowledge(local:boolean, enabled:boolean) {
  const [value,set] = useState<Knowledge|null>()
  useEffect(() => {
    if (!local || !enabled) { set(undefined); return }
    const controller = new AbortController()
    const timeout = setTimeout(()=>controller.abort(),14000)
    let active = true
    fetch('/api/lab-context',{mode:'same-origin',redirect:'error',cache:'no-store',
      headers:{'X-Lab-View':'1'}, signal:controller.signal})
      .then(async res => { if (!res.ok) throw Error(); return parseKnowledge(await res.json()) })
      .then(data => { if (active) set(data) })
      .catch(()=>{ if (active) set(null) })
    return () => { active=false; clearTimeout(timeout); controller.abort() }
  },[local,enabled])
  return local ? value : sample
}

type Projection = ReturnType<typeof sliceFacts>
const dimensions = {entity:'Сущность',role:'Роль',status:'Статус',relation:'Связь',evidence:'Достоверность'}
const palette = ['#18498e','#b1384b','#197365','#93610e','#744697','#006f87','#8d4264',
  '#2445a5','#90580c','#135a6c','#99411b','#515896','#8a2168','#596c18','#285272','#a53224',
  '#5a338d','#2b6071','#673964','#234690']
function color(d:MetaDimension,code:string) {
  if (code==='unknown'||code==='unclassified') return '#646c76'
  return palette[(metacodes[d] as readonly string[]).indexOf(code)%palette.length]
}
const names:Record<string,string> = {
  reported_working:'Работает по описанию', specified:'Есть спецификация', draft:'Черновик',
  verified:'Проверено',documented:'Документировано',proposed:'Предложено',direct:'Прямое наблюдение',
  inferred:'Вывод', unknown:'Нет данных', unclassified:'Без роли', depends_on:'Зависит от',
  references:'Упоминает', cites:'Цитирует',open:'Открыто',closed:'Закрыто',future:'В планах',
  idea:'Идея',decision:'Решение',research:'Исследование',task:'Задача',note:'Запись',event:'Событие',
  claim:'Утверждение',observation:'Наблюдение',problem:'Проблема',project:'Проект',
}
function Tag({axis,code}:{axis:MetaDimension;code:string}) {
  return <span className="meta-tag" data-tag={code} style={{color:color(axis,code)}}>{names[code]??code}</span>
}
const axes = Object.keys(dimensions) as MetaDimension[]

function Metacodes({facet,filter,counts}:{facet:Facet;filter:(next:Facet)=>void;counts:Record<string,number>}) {
  const {dimension,value}=facet
  return <div className="meta-controls">
    <select aria-label="Метакоды" value={dimension}
      onChange={e=>filter({dimension:e.target.value as Facet['dimension'],value:null})}>
      <option value="off">Метакоды · все записи</option>
      {axes.map(d=><option key={d} value={d}>{dimensions[d]}</option>)}
    </select>
    {dimension!=='off' && <div className="knowledge-tabs">
      {metacodes[dimension].filter(k=>counts[k]||k===value).map(k=>
        <button key={k} data-metacode={k} aria-pressed={value===k}
          onClick={()=>filter({dimension,value:value===k?null:k})}>
          <Tag axis={dimension} code={k}/> · {counts[k]??0}
        </button>)}
      <button onClick={()=>filter(resetFacet)}>Сбросить</button>
    </div>}
  </div>
}
function Codes({tags,filter}:{tags:Tags;filter:(next:Facet)=>void}) {
  return <div className="meta-facts">{axes.map(d=>
    <button key={d} onClick={()=>filter({dimension:d,value:tags[d]})}>
      {dimensions[d]} <Tag axis={d} code={tags[d]}/>
    </button>)}</div>
}

const labels = {context:'Контекст', decisions:'Решения',tasks:'Задачи',intake:'Открытые идеи',
  conflicts:'Противоречия',week:'7 дней',impact:'Влияние',off:'Закрыть'}
const kinds = {decision:'Решение',task:'Задача',intake:'Intake',conflict:'Противоречие',principle:'Принцип',
  research:'Исследование',note:'Заметка',dependency:'Зависимость',change:'История'}

export function KnowledgePanel({projection,facet,filter,lens,scope,evidence,change,pick,visit,open,local}:{
  facet:Facet; filter:(f:Facet)=>void; projection:Projection; lens:LabLens; scope?:string; evidence:string|null
  change:(lens:LabLens,scope?:string)=>void; pick:(id:string|null)=>void
  visit:(id:string)=>void; open:(r:Fact)=>void; local:boolean
}) {
  const {records,gaps,coverage}=projection
  const [search,setSearch]=useState('')
  const [limit,more]=useState(30)
  const fact=records.find(r=>r.id===evidence)
  const filtered=records.filter(r=>[r.title,r.project,r.excerpt,r.source,...r.related??[]].join(' ')
    .toLowerCase().includes(search.trim().toLowerCase()))
  return <section className="lab-knowledge">
    <small>{local?'SOVRN':'Демо'} / {scope?.slice(8) ?? 'Вся карта'}</small>
    <h3>{labels[lens]} · {records.length}</h3>
    <div className="knowledge-tabs">
      {(Object.keys(labels) as LabLens[]).filter(k=>k!=='off' && (k!=='impact'||scope)).map(k=>
        <button key={k} data-lens={k} aria-pressed={k===lens} onClick={()=>change(k,scope)}>{labels[k]}</button>)}
      {scope && <button onClick={()=>change(lens==='impact'?'context':lens)}>Вся карта</button>}
    </div>
    <Metacodes facet={facet} filter={filter} counts={projection.counts}/>
    {coverage==='loading' && <p>Загрузка источников…</p>}
    {coverage==='unavailable' && <p>Источник недоступен. Выборка неполна.</p>}
    {!!gaps.length && <details><summary>Ограничения выборки · {gaps.length}</summary>
      {gaps.map((g,i)=><p key={i}>{g}</p>)}</details>}
    {fact ? <article data-evidence={fact.id}>
      <button onClick={()=>pick(null)}>← К списку</button>
      <small>{kinds[fact.kind]} · {fact.project.slice(8)}</small>
      <h4><ProjectMark id={fact.project}/>{fact.title}</h4>
      <Codes tags={projection.tags.get(fact.id)!} filter={filter}/>
      {fact.pillar !== undefined && <strong>{pillars[fact.pillar]?.name}</strong>}
      <p>{fact.excerpt}</p>
      <code>{fact.source}{fact.line ? ':'+fact.line : ''}</code>
      {fact.edge && <button onClick={()=>open(fact)}>Открыть источник</button>}
      {[fact.project,...fact.related??[]].map(id=><button key={id} onClick={()=>visit(id)}>↗ {id.slice(8)}</button>)}
    </article> : <>
      <input aria-label="Поиск по источникам" placeholder="Проект, текст или путь" value={search}
        onChange={e=>setSearch(e.target.value)} />
      {!filtered.length && coverage!=='loading' && <p>В доступных источниках совпадений нет.</p>}
      {filtered.slice(0,limit).map(r=><button key={r.id} data-record={r.id} onClick={()=>pick(r.id)}>
        <small><ProjectMark id={r.project} size={16}/>{kinds[r.kind]} · {r.project.slice(8)}</small>
        {facet.dimension!=='off' && <Tag axis={facet.dimension} code={projection.tags.get(r.id)![facet.dimension]}/>} {r.title}
      </button>)}
      {filtered.length>limit && <button onClick={()=>more(limit+30)}>Ещё · {filtered.length-limit}</button>}
    </>}
  </section>
}

export function KnowledgeOverlay({projection,facet,evidence,items,camera,size}:{
  projection:Projection; facet:Facet; evidence:string|null; items:Item[]; camera:Camera; size:{w:number;h:number}
}) {
  const points=new Map(items.map(n=>[n.id,project(n,camera)]))
  const counts=new Map<string,number>()
  const links=new Map<string,[string,string]>()
  const rings=new Map<string,Map<string,number>>()
  const {dimension}=facet
  for(const r of projection.records) {
    if(evidence && r.id!==evidence) continue
    if (dimension!=='off') {
      const codes=rings.get(r.project)??new Map<string,number>()
      const code=projection.tags.get(r.id)![dimension]
      codes.set(code,(codes.get(code)??0)+1)
      rings.set(r.project,codes)
    }
    counts.set(r.project,(counts.get(r.project)??0)+1)
    for(const target of r.related??[]) links.set(r.project+'→'+target,[r.project,target])
  }
  return <svg className="knowledge-overlay" aria-hidden="true" viewBox={[-size.w/2,-size.h/2,size.w,size.h].join(' ')}>
    {Array.from(links,([id,[from,to]])=>{
      const a=points.get(from), b=points.get(to)
      return a && b && <line key={id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#136e77"
        strokeWidth={evidence?2:1} opacity={evidence?1:.5} strokeDasharray="4 3" />
    })}
    {dimension!=='off' && Array.from(rings,([id,codes])=>{
      const p=points.get(id)
      let offset=0
      return p && <g key={id} data-semantic-ring={id} transform={'translate('+p.x+' '+p.y+') rotate(-90)'}>
        {metacodes[dimension].filter(k=>codes.has(k)).map(k=>{
          const length=100*codes.get(k)!/counts.get(id)!
          const start=offset
          offset+=length
          return <circle key={k} r={17} fill="none" pathLength={100} strokeWidth={3}
            stroke={color(dimension,k)} strokeDasharray={length+' '+(100-length)} strokeDashoffset={-start}/>
        })}
      </g>
    })}
    {dimension==='off' && Array.from(counts,([id,n])=>{
      const p=points.get(id)
      return p && <g key={id} transform={'translate('+(p.x+14)+' '+(p.y-14)+')'}>
        <rect x="-12" y="-8" width="24" height="16" rx="6" fill="#125961"/>
        <text fill="white" textAnchor="middle" y="4" fontSize="11">{n}</text>
      </g>
    })}
  </svg>
}
