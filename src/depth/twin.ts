import type { Entity } from '../lab/geometry'
import type { NetLink } from './network'

// Retain the actual edge objects for selection, source lookup and rendering.
// A run starts from the registry every time, so undo cannot leave derived failures behind.
export function simulate(
  nodes: readonly Entity[],
  links: readonly NetLink[],
  disabled: ReadonlySet<string>,
  cut: ReadonlySet<NetLink>,
) {
  const machines = new Set(nodes.filter((n) => n.layer === 0).map((n) => n.id))
  const jobs = new Set(
    nodes.filter((n) => n.layer === 1 && !n.id.startsWith('external:')).map((n) => n.id),
  )
  const known = new Set(nodes.filter((n) => n.layer !== 2).map((n) => n.id))
  const down = new Set([...disabled].filter((id) => known.has(id)))
  const uncertain = new Set<string>()
  const hosts = new Map<string, Set<string>>()
  const routes: NetLink[] = []
  for (const link of links) {
    const { from, to } = link
    if (!known.has(from) || !known.has(to)) continue
    if (link.kind !== 'placement') {
      routes.push(link)
    } else if (jobs.has(from) && machines.has(to)) {
      const group = hosts.get(from) ?? new Set<string>()
      group.add(to)
      hosts.set(from, group)
    }
  }
  for (const job of jobs) {
    if (down.has(job)) continue
    const group = hosts.get(job)
    if (!group) {
      uncertain.add(job)
      continue
    }
    const lost = [...group].filter((id) => down.has(id)).length
    if (lost === group.size) down.add(job)
    else if (lost) uncertain.add(job)
  }

  const blocked = new Set<NetLink>()
  const affected = new Set<string>()
  for (const link of routes) {
    if (!cut.has(link) && !down.has(link.from) && !down.has(link.to)) continue
    blocked.add(link)
    if (jobs.has(link.from) && !down.has(link.from)) affected.add(link.from)
  }

  // Only the two model paths have comparable purpose. A surviving candidate
  // says nothing about pool policy, capacity or a successful switchover.
  const alternatives = new Map<string, NetLink[]>()
  const localModel = (l: NetLink) => l.kind === 'route' && l.to === 'workload:Renderer'
  const cloudModel = (l: NetLink) => l.kind === 'external' && l.to === 'external:cloud'
  for (const lost of blocked) {
    if (!affected.has(lost.from) || lost.from !== 'workload:Demo Gateway') continue
    const other = localModel(lost) ? cloudModel : cloudModel(lost) ? localModel : undefined
    if (!other) continue
    const candidates = routes.filter((l) => l.from === lost.from && other(l) && !blocked.has(l))
    if (candidates.length) alternatives.set(lost.from, candidates)
  }
  return { down, uncertain, blocked, affected, alternatives }
}
