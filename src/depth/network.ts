import type { Entity, Link } from '../lab/geometry'

export interface NetLink extends Link {
  kind: 'placement' | 'route' | 'local' | 'external'
  label: string
  detail: string
  evidence: 'registry' | 'config' | 'design'
  conflict?: string
}

export interface Zone {
  id: string
  label: string
  ids: string[]
  source: string
}

const revision = 'Demo'
const tiers: [string, string, string[]][] = [
  ['local', 'Локальный флот', ['compute-1', 'edge-1', 'compute-2', 'spare', 'archive']],
  ['workstation', 'Рабочая станция', ['desk']],
  [
    'cloud',
    'Облачный флот',
    ['region-a', 'region-b', 'sandbox', 'sandbox-gpu'],
  ],
]

const gateway = 'workload:Demo Gateway'
const floor = 'workload:Renderer'
const speech = 'workload:Captioning'
const cloud = 'external:cloud'

export function topology(nodes: readonly Entity[], edges: readonly Link[]) {
  const machines = nodes.filter((n) => n.layer === 0)
  const services = nodes.filter((n) => n.layer === 1)
  const names = new Map(machines.map((n) => [n.id, n.label]))
  const workloads = new Set(services.map((n) => n.id))
  const hosts = new Map<string, string>()
  const links: NetLink[] = []
  for (const edge of edges) {
    if (edge.kind !== 'runs-on' || !workloads.has(edge.from) || !names.has(edge.to)) continue
    hosts.set(edge.from, edge.to)
    links.push({
      ...edge,
      kind: 'placement',
      evidence: 'registry',
      label: 'Размещение',
      detail: 'Реестр указывает машину для нагрузки. Состояние процесса неизвестно.',
    })
  }
  const gaps = services.filter((n) => !hosts.has(n.id)).map((n) => n.id)
  const zones: Zone[] = []
  const known = new Set<string>()
  for (const [id, label, members] of tiers) {
    const ids = members.map((m) => 'machine:' + m).filter((m) => names.has(m))
    if (!ids.length) continue
    zones.push({ id, label, ids, source: revision + ' · Demo · tier + host_now' })
    ids.forEach((m) => known.add(m))
    for (const [service, host] of hosts) if (ids.includes(host)) ids.push(service)
  }
  const unknown = machines.filter((n) => !known.has(n.id)).map((n) => n.id)
  for (const n of services) if (!known.has(hosts.get(n.id) ?? '')) unknown.push(n.id)
  if (unknown.length)
    zones.push({
      id: 'unknown',
      label: 'Зона неизвестна',
      ids: unknown,
      source: 'Нет привязки к машине или данных о её группе',
    })

  // Only attach the static gateway routes to the matching local snapshot.
  if (hosts.get(gateway) === 'machine:edge-1') {
    if (hosts.get(floor) === 'machine:compute-1')
      links.push({
        from: gateway,
        to: floor,
        kind: 'route',
        evidence: 'config',
        label: 'Mesh',
        detail: 'Пример пути от шлюза к модулю рендеринга.',
        source: revision + ' · renderer',
      })
    const source = revision + ' · external service'
    zones.push({ id: 'external', label: 'Внешние провайдеры', ids: [cloud], source })
    links.push({
      from: gateway,
      to: cloud,
      kind: 'external',
      evidence: 'design',
      label: 'Облачный рендеринг',
      detail:'Резервная точка рендеринга в учебной модели.',
      source,
    })
    const discrepancy = hosts.get(speech) === 'machine:compute-1'
    links.push({
      from: gateway,
      to: gateway,
      kind: 'local',
      evidence: 'config',
      label:'Caption · loopback',
      detail:'Пример локального резерва.',
      source:revision+' · loopback',
      ...(discrepancy ? {conflict:'В примере основной процесс закреплён за Compute, а резервный — за Edge.'}:{}),
    })
  }
  return { links, zones, gaps }
}
