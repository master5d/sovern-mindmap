import type { Link } from '../lab/geometry'

export type Mode = 'Dependencies' | 'Impact' | 'Trace'
export interface Explore {
  mode: Mode
  target?: string
  pinned?: string
}
export interface Route {
  edges: Link[]
  focus: Set<string>
  distance: Map<string, number>
}
export function routeKey(link: Link) {
  return link.from + '→' + link.to
}

// Stored edges always point from consumer to provider. Impact walks them
// backwards without reversing the arrows displayed on the map.
export function routes(links: Link[], start: string, options: Explore): Route {
  const reverse = options.mode === 'Impact'
  const trace = options.mode === 'Trace'
  const next = (e: Link) => (reverse ? e.from : e.to)
  const adjacency = new Map<string, Link[]>()
  for (const e of links) {
    if (
      e.kind === 'mention' ||
      e.from === e.to ||
      !e.from.startsWith('project:') ||
      !e.to.startsWith('project:')
    )
      continue
    const key = reverse ? e.to : e.from
    const group = adjacency.get(key) ?? []
    group.push(e)
    adjacency.set(key, group)
  }
  const distance = new Map([[start, 0]])
  const previous = new Map<string, Link>()
  const queue = [start]
  const edges: Link[] = []
  const focus = new Set<string>()
  for (const id of queue) {
    const neighbours = adjacency.get(id) ?? []
    neighbours.sort((a, b) => next(a).localeCompare(next(b), 'en'))
    for (const edge of neighbours) {
      const n = next(edge)
      if (!distance.has(n)) {
        distance.set(n, distance.get(id)! + 1)
        previous.set(n, edge)
        queue.push(n)
      }
      if (!trace && !focus.has(routeKey(edge))) {
        edges.push(edge)
        focus.add(routeKey(edge))
      }
    }
  }
  if (trace) {
    let id = options.target
    while (id && previous.has(id)) {
      const edge = previous.get(id)!
      focus.add(routeKey(edge))
      edges.unshift(edge)
      id = edge.from
    }
  }
  return { edges, focus, distance }
}
