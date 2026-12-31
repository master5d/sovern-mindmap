import { useEffect, useState } from 'react'
import { project, type Camera, type Item } from '../lab/geometry'
import type { LabLens } from '../shared/labControl'
import { parseKnowledge, sample, type Knowledge, type Fact, type projectFacts } from './knowledge'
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

type Projection = ReturnType<typeof projectFacts>
const labels = {context:'Контекст', decisions:'Решения',tasks:'Задачи',intake:'Открытые идеи',
  conflicts:'Противоречия',week:'7 дней',impact:'Влияние',off:'Закрыть'}
const kinds = {decision:'Решение',task:'Задача',intake:'Intake',conflict:'Противоречие',principle:'Принцип',
  research:'Исследование',note:'Заметка',dependency:'Зависимость',change:'История'}

export function KnowledgePanel({projection,lens,scope,evidence,change,pick,visit,open,local}:{
  projection:Projection; lens:LabLens; scope?:string; evidence:string|null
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
    {coverage==='loading' && <p>Загрузка источников…</p>}
    {coverage==='unavailable' && <p>Источник недоступен. Выборка неполна.</p>}
    {!!gaps.length && <details><summary>Ограничения выборки · {gaps.length}</summary>
      {gaps.map((g,i)=><p key={i}>{g}</p>)}</details>}
    {fact ? <article data-evidence={fact.id}>
      <button onClick={()=>pick(null)}>← К списку</button>
      <small>{kinds[fact.kind]} · {fact.project.slice(8)}</small>
      <h4>{fact.title}</h4>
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
        <small>{kinds[r.kind]} · {r.project.slice(8)}</small>{r.title}
      </button>)}
      {filtered.length>limit && <button onClick={()=>more(limit+30)}>Ещё · {filtered.length-limit}</button>}
    </>}
  </section>
}

export function KnowledgeOverlay({records,evidence,items,camera,size}:{
  records:Fact[]; evidence:string|null; items:Item[]; camera:Camera; size:{w:number;h:number}
}) {
  const points=new Map(items.map(n=>[n.id,project(n,camera)]))
  const counts=new Map<string,number>()
  const links=new Map<string,[string,string]>()
  for(const r of records) {
    if(evidence && r.id!==evidence) continue
    counts.set(r.project,(counts.get(r.project)??0)+1)
    for(const target of r.related??[]) links.set(r.project+'→'+target,[r.project,target])
  }
  return <svg className="knowledge-overlay" aria-hidden="true" viewBox={[-size.w/2,-size.h/2,size.w,size.h].join(' ')}>
    {Array.from(links,([id,[from,to]])=>{
      const a=points.get(from), b=points.get(to)
      return a && b && <line key={id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#136e77"
        strokeWidth={evidence?2:1} opacity={evidence?1:.5} strokeDasharray="4 3" />
    })}
    {Array.from(counts,([id,n])=>{
      const p=points.get(id)
      return p && <g key={id} transform={'translate('+(p.x+14)+' '+(p.y-14)+')'}>
        <rect x="-12" y="-8" width="24" height="16" rx="6" fill="#125961"/>
        <text fill="white" textAnchor="middle" y="4" fontSize="11">{n}</text>
      </g>
    })}
  </svg>
}
