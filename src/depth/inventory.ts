import type { Entity, Link } from '../lab/geometry'
import { topology } from './network'

export interface Fact {
  label: string
  source: string
}

export interface Device {
  id: string
  interfaces: Fact[]
  site?: Fact
  failure?: Fact
  power?: Fact
  overlay?: Fact
  note?: Fact
}

export interface InventoryLink extends Fact {
  from: string
  to: string
  kind: 'physical' | 'overlay'
}

const records = new Map<string,Omit<Device,'id'>>()
for(const id of ['edge-1','compute-1','compute-2','desk','region-a','region-b','sandbox','sandbox-gpu']){
  const source='Demo · inventory'
  records.set('machine:'+id,{
    interfaces:[{label:'Virtual link',source}],
    overlay:{label:'Demo mesh',source},
    ...(id.startsWith('region-')?{site:{label:'Демо-регион '+id.slice(-1),source}}:{}),
  })
}
for(const id of ['archive','spare'])records.set('machine:'+id,{interfaces:[],note:{label:'Запланировано',source:'Demo · inventory'}})

export function inventory(nodes: readonly Entity[], edges: readonly Link[]) {
  const devices: Device[] = nodes
    .filter((node) => node.layer === 0)
    .map(({ id }) => {
      const record = records.get(id)
      return { id, ...record, interfaces: [...(record?.interfaces ?? [])] }
    })
  const { links } = topology(nodes, edges)
  const hosts = (id: string) =>
    new Set(links.filter((l) => l.kind === 'placement' && l.from === id).map((l) => l.to))
  const paths: InventoryLink[] = []
  for (const route of links) {
    // The only documented machine path is the renderer recipe. Service
    // co-location or common membership alone does not establish a path.
    if (route.kind !== 'route' || route.label !== 'Mesh') continue
    const from = hosts(route.from)
    const to = hosts(route.to)
    if (from.size !== 1 || to.size !== 1) continue
    paths.push({
      from: [...from][0],
      to: [...to][0],
      kind: 'overlay',
      label: 'Mesh · Gateway → Renderer · по конфигурации',
      source: route.source,
    })
  }
  return { devices, links: paths }
}
