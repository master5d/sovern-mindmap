import { placeCarpet, type CarpetPlan } from './spatial'
import { demoHistory } from './demo'
import { arrange, type Item, type Link, type Entity, type Slots } from '../lab/geometry'
import type { LiveData } from './live'

interface Stamp {
  at: number
  rev: string
}
interface Registry extends Stamp {
  projects: string[] | null
  machines: string[] | null
  workloads: { name: string; host: string | null }[] | null
}
export interface HistoryData {
  frames: Registry[]
  origins: (Stamp & { name: string })[]
  profile?: boolean
}
export interface Moment extends Stamp {
  items: Item[]
  edges: Link[]
  added: Item[]
  removed: Item[]
  moves: { from: Item; to: Item; load: Item }[]
  coverage: boolean[]
  notes: string[]
  title: string
}
export async function loadHistory(): Promise<HistoryData> {
  return demoHistory()
}

export function structure(data: HistoryData, current: Item[], slots: Slots, carpet = false, carpetPlan?: CarpetPlan) {
  const groups = new Map<string, string>()
  for (const key of Object.keys(slots)) {
    try {
      const [group, id] = JSON.parse(key)
      if (typeof group === 'string' && typeof id === 'string') groups.set(id, group)
    } catch { /* invalid legacy keys have no placement evidence */ }
  }
  const entities = new Map<string, Entity>(current.map((n) => [n.id, n]))
  for (const frame of data.frames) {
    for (const label of frame.projects ?? []) {
      const id = 'project:' + label.toLowerCase()
      if (!entities.has(id))
        entities.set(id, { id, label, layer: 2, group: groups.get(id) ?? 'history', source: 'registry' })
    }
    for (const label of frame.machines ?? []) {
      const id = 'machine:' + label
      if (!entities.has(id))
        entities.set(id, { id, label, layer: 0, group: 'machine', source: 'inventory' })
    }
    for (const { name: label } of frame.workloads ?? []) {
      const id = 'workload:' + label
      if (!entities.has(id))
        entities.set(id, { id, label, layer: 1, group: 'workload', source: 'workloads.json' })
    }
  }
  const positioned = arrange([...entities.values()], slots).items
  // Pin the live map before adding entities found only in archived frames.
  // This temporary extension never writes history-only IDs to browser storage.
  const all = carpet ? placeCarpet(positioned, carpetPlan ?? placeCarpet(current).plan).items : positioned
  const byId = new Map(all.map((n) => [n.id, n]))
  const project = (name: string) => 'project:' + name.toLowerCase()
  const frames: Moment[] = []
  const firstRegistry = data.frames.find((f) => f.projects !== null)?.at ?? Infinity
  const origins = data.origins.filter((o) => o.at < firstRegistry && byId.has(project(o.name)))
  const known = new Set<string>()
  // Preserve first-parent order even when Git timestamps go backwards.
  const stream: (Registry | HistoryData['origins'][number])[] = []
  const pending = origins.sort((a, b) => a.at - b.at)
  for (const frame of data.frames) {
    while (pending.length && pending[0].at <= frame.at) stream.push(pending.shift()!)
    stream.push(frame)
  }
  stream.push(...pending)
  let state: Registry | undefined
  let last: Moment | undefined
  let registered = false
  for (const step of stream) {
    const prior = state
    const origin = 'name' in step
    if (origin) known.add(project(step.name))
    else state = step
    const notes: string[] = []
    const registry = state?.projects
    if (registry) registered = true
    const early = !registered
    const ids = new Set(early ? known : (registry?.map(project) ?? []))
    if (early) notes.push('Истоки Git нынешних проектов. Дата вступления в лабу неизвестна.')
    else if (!registry) notes.push('Нет данных реестра проектов.')
    if (!state?.machines) notes.push('Нет данных о машинах.')
    if (!state?.workloads) notes.push('Нет данных о нагрузках.')
    for (const name of state?.machines ?? []) ids.add('machine:' + name)
    const edges: Link[] = []
    for (const { name, host } of state?.workloads ?? []) {
      const from = 'workload:' + name
      ids.add(from)
      if (host && ids.has('machine:' + host))
        edges.push({ from, to: 'machine:' + host, kind: 'runs-on', source: 'host_now' })
    }
    const items = all.filter((n) => ids.has(n.id))
    const prevIds = new Set(last?.items.map((n) => n.id))
    const comparable = (n: Item) =>
      n.layer === 0
        ? !!(state?.machines && prior?.machines)
        : n.layer === 1
          ? !!(state?.workloads && prior?.workloads)
          : early || !!(registry && prior?.projects)
    const added = items.filter((n) => !prevIds.has(n.id) && comparable(n))
    const removed = (last?.items ?? []).filter((n) => !ids.has(n.id) && comparable(n))
    const moves = edges.flatMap((edge) => {
      const old = last?.edges.find((e) => e.from === edge.from)
      return old && old.to !== edge.to
        ? [{ from: byId.get(old.to)!, to: byId.get(edge.to)!, load: byId.get(edge.from)! }]
        : []
    })
    if (!origin) {
      if (state?.machines && !prior?.machines)
        notes.push('Базовый снимок машин · ' + state.machines.length)
      if (state?.workloads && !prior?.workloads)
        notes.push('Базовый снимок нагрузок · ' + state.workloads.length)
      if (registry && !prior?.projects)
        notes.push('Базовый снимок реестра проектов · ' + registry.length)
    }
    const title = origin
      ? 'Demo · ' + step.name
      : step === data.frames[0]
        ? 'Первый коммит Atlas'
        : 'Реестры Atlas'
    last = {
      coverage: [!!state?.machines, !!state?.workloads, early ? known.size > 0 : !!registry],
      at: step.at,
      rev: step.rev,
      items,
      edges,
      added,
      removed,
      moves,
      notes,
      title,
    }
    frames.push(last)
  }
  return { frames, all: all.filter((n) => frames.some((f) => f.items.includes(n))) }
}

export function appendSample(history: LiveData[], sample: LiveData, now: number) {
  const next = history.filter((s) => s.at > now - 3600 && s.at < now)
  return [...next, { ...sample, at: now }].slice(-240)
}
