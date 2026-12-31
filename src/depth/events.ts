import type { Link } from '../lab/geometry'
import type { Pillar } from './pillars'

export type Agent = { id: string; project: string; client: string; task: string; seen: number }
export type Switch = { from: string; to: string; at: number; agent?: string }
export type Events = {
  at: number
  git: Record<string, number[]>
  agents: Agent[] | null
  interactions: Switch[]
}

const day = 86400
export function parseEvents(input: unknown, ids: Set<string>, now: number): Events {
  const raw = input as Events
  if (!raw || !Number.isFinite(raw.at) || now - raw.at > 120 || raw.at > now + 10)
    throw Error('Missing or stale event source')
  const git: Events['git'] = {}
  const validTime = (t: number) => Number.isSafeInteger(t) && t > 0 && t <= raw.at
  for (const id of ids) {
    const values = raw.git?.[id]
    if (Array.isArray(values) && values.length && values.every(validTime))
      git[id] = values.slice().sort((a, b) => a - b)
  }
  const agents = Array.isArray(raw.agents) ? raw.agents.filter(a => a && ids.has(a.project)
    && validTime(a.seen) && raw.at - a.seen <= 180
    && [a.id, a.client, a.task].every(s => typeof s === 'string' && s.length <= 180)) : null
  const interactions = Array.isArray(raw.interactions) ? raw.interactions.filter(s =>
    s && ids.has(s.from) && ids.has(s.to) && s.from !== s.to && validTime(s.at)
    && raw.at - s.at < 120) : []
  return { at: raw.at, agents, git, interactions }
}

export function projectSignal(events: Events | undefined, id: string) {
  const stamps = events?.git[id]
  const last = stamps?.[stamps.length - 1]
  if (!events || !last) return { age: undefined, opacity: 1, recent: false }
  const age = Math.max(0, events.at - last) / day
  return { age, opacity: 1 - .52 * Math.min(1, Math.max(0, (age - 1) / 29)), recent: age < 1 }
}

export function boundProfiles(id: string, pillars: Pillar[]) {
  return pillars.flatMap((p, index) =>
    p.sections.some(s => s.bindings.some(b => b.id === id)) ? [index] : [])
}

// A switch is not an edge. Animate only along an existing dependency,
// in observation order, even if the arrow points the other way.
export function routeForSwitch(move: Switch, edges: Link[]) {
  const match = (from: string, to: string) => edges.findIndex(e =>
    e.kind !== 'mention' && e.from === from && e.to === to)
  const direct = match(move.from, move.to)
  const index = direct >= 0 ? direct : match(move.to, move.from)
  return index < 0 ? null : { index, reverse: direct < 0 }
}

export function exampleEvents(): Events {
  const at = Date.UTC(2024, 5, 1) / 1000
  return {
    at,
    git: {
      'project:atlas': [at - 90 * day, at - 50 * day, at - 3 * day, at - 20],
      'project:library': [at - 85 * day, at - 2 * day, at - 600],
      'project:canvas': [at - 92 * day, at - 40 * day],
    },
    agents: [{id:'sample', project:'project:atlas', client:'Demo', task:'Проверка сборки', seen:at}],
    interactions: [{from:'project:library', to:'project:atlas', at:at - 3, agent:'sample'}],
  }
}

// Initial loads, gaps in coverage and rewritten histories are not new commits.
export function additions(before: number[] | undefined, after: number[]) {
  return !!before?.length && after.length > before.length && before.every((t, i) => t === after[i])
}
