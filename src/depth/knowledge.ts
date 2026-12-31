import type { Link } from '../lab/geometry'
import type { LabLens } from '../shared/labControl'
import type { Events } from './events'
import { pillars } from './pillars'
import { routes } from './routes'

export type Fact = {
  id: string; project: string; kind: 'decision'|'task'|'note'|'research'|'intake'|'conflict'|'principle'|'dependency'|'change'
  source: string; title: string; excerpt: string; line?: number; related?: string[]
  labels?: string[]; draft?: boolean; open?: boolean; pillar?: number; edge?: Link
}
export type Knowledge = { records: Fact[]; gaps: string[] }
export const sample: Knowledge = { gaps: [], records: [
  { id:'demo-decision', kind:'decision', labels:['decision','reference'], project:'project:library', title:'Общие типы в Atlas',
    source:'Library/main.ts', line:1, excerpt:'Library использует Atlas, чтобы хранить типы в одном месте.', related:['project:atlas'] },
  { id:'demo-task', kind:'task', open:true, project:'project:canvas', title:'Проверить масштабирование',
    source:'Canvas/BACKLOG.md', line:8, excerpt:'Сохранить позицию выбранного проекта при смене масштаба.' },
  { id:'demo-intake', kind:'intake', open:true, project:'project:atlas', title:'Сравнить версии схемы',
    source:'Atlas/ideas.md', line:2, excerpt:'Исследовать визуальное сравнение двух ревизий.' },
] }

export function parseKnowledge(data: Knowledge): Knowledge {
  if (!Array.isArray(data.gaps) || !data.gaps.every(g => typeof g === 'string') ||
    !Array.isArray(data.records) || !data.records.every(r =>
      r && ['decision','task','note','research','intake','conflict'].includes(r.kind) &&
      [r.id,r.project,r.title,r.source,r.excerpt].every(x => typeof x === 'string') &&
      (r.labels === undefined || (Array.isArray(r.labels) && r.labels.length<=48 &&
        r.labels.every(x=>typeof x==='string' && x.length<=48))) &&
      (!r.related || (Array.isArray(r.related) && r.related.every(x => typeof x === 'string'))) &&
      (r.line === undefined || Number.isSafeInteger(r.line)) &&
      (r.pillar === undefined || Number.isSafeInteger(r.pillar)))) throw Error('Invalid projection')
  return data
}

const bindings = pillars.flatMap((p,pillar) => p.sections.flatMap((s,i) =>
  s.bindings.flatMap((b,j): Fact[] => b.id.startsWith('project:') ? [{
    id:'binding-'+pillar+'-'+i+'-'+j, project:b.id, kind:'principle', pillar, draft:/draft|черновик/i.test(p.status),
    title:s.title, source:b.source, excerpt:s.summary+' · '+b.reason+' · '+p.status,
  }] : [])))

export function projectFacts(lens: LabLens, scope: string | undefined, data: Knowledge | null | undefined,
  edges: Link[], events?: Events | null) {
  let records: Fact[] = [], gaps: string[] = []
  let pending = false
  if (lens === 'impact' && scope) {
    const path = routes(edges,scope,{mode:'Impact'})
    records = path.edges.filter(e => e.from !== scope).map(e => ({
      id:'dependency-'+edges.indexOf(e), kind:'dependency', project:e.from, related:[e.to],
      title:e.from.slice(8)+' → '+e.to.slice(8), source:e.source, edge:e,
      excerpt:e.kind+' · шагов до проекта: '+path.distance.get(e.from),
    }))
  } else if (lens === 'week') {
    pending = events === undefined
    if (events) {
      gaps = ['Только доступная история Git за 7 суток до '+new Date(events.at*1000).toISOString()+'. Без содержимого diff.']
      Object.entries(events.git).forEach(([project,times]) => {
        if (scope && scope !== project) return
        const recent = times.filter(t => t > events.at-604800 && t <= events.at)
        if (recent.length) records.push({
          id:'week-'+project, project, kind:'change',
          title:project.slice(8)+' · коммитов: '+recent.length, source:'Git',
          excerpt:'Последний · '+new Date(Math.max(...recent)*1000).toISOString(),
        })
      })
    }
  } else if (lens !== 'off') {
    pending = data === undefined
    gaps = [...(data?.gaps ?? [])]
    if (lens === 'conflicts') gaps.push('Только явно зафиксированные противоречия. Отсутствие записей не подтверждает соответствие принципам.')
    records = [...bindings,...(data?.records ?? [])].filter(r =>
      (!scope || scope === r.project || r.related?.includes(scope)) &&
      (lens === 'context' || (lens === 'decisions' && r.kind === 'decision') ||
        (lens === 'tasks' && r.kind === 'task' && r.open === true) ||
        (lens === 'intake' && r.kind === 'intake' && r.open === true) ||
        (lens === 'conflicts' && r.kind === 'conflict')))
  }
  const unavailable = lens === 'week' ? events === null : lens !== 'impact' && lens !== 'off' && data === null
  const coverage = pending ? 'loading' : unavailable ? 'unavailable' : gaps.length ? 'partial' : 'ready'
  const ids = new Set(records.flatMap(r => [r.project,...(r.related ?? [])]))
  if (lens === 'impact' && scope) ids.delete(scope)
  return { records, ids, gaps, coverage } as const
}
