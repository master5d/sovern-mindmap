import type { Item } from '../lab/geometry'
import type { NetLink } from './network'

// Show placements and one service hop. Never infer a host-to-host route.
export function fabricGroup(host: string, nodes: readonly Item[], links: readonly NetLink[]) {
  const ids = new Set(nodes.map((n) => n.id))
  const valid = links.filter((l) => ids.has(l.from) && ids.has(l.to))
  const placements = valid.filter((l) => l.kind === 'placement' && l.to === host)
  if (!placements.length) return
  const local = new Set(placements.map((l) => l.from))
  const routes = valid.filter((l) => l.kind !== 'placement' && (local.has(l.from) || local.has(l.to)))
  const peers = new Set(routes.flatMap((l) => [l.from, l.to]).filter((id) => !local.has(id)))
  const ordered = [...nodes].sort((a, b) => a.id.localeCompare(b.id, 'en'))
  const jobs = ordered.filter((n) => local.has(n.id))
  const remote = ordered.filter((n) => peers.has(n.id))
  const center = peers.size ? -102 : 0
  const rings = Math.ceil(jobs.length / 8)
  // Bound the layer gap so no rotating inner ring can project onto its host in ISO.
  const height = Math.min(46, 31 / rings)
  const points = [{ ...nodes.find((n) => n.id === host)!, x: center, y: 0, z: -height }]
  const connected = new Set(routes.flatMap((l) => [l.from, l.to]))
  jobs.sort((a, b) => Number(connected.has(b.id)) - Number(connected.has(a.id)))
  for (let i = 0; i < jobs.length; i++) {
    const ring = Math.floor(i / 8)
    const angle = ((i % 8) * 2 * Math.PI) / Math.min(8, jobs.length - ring * 8)
    const radius = (185 * (ring + 1)) / rings
    points.push({
      ...jobs[i],
      x: center + radius * Math.cos(angle),
      y: radius * Math.sin(angle),
      z: height,
    })
  }
  remote.forEach((n, i) =>
    points.push({
      ...n,
      x: 308,
      y: (i - (remote.length - 1) / 2) * Math.min(169, 380 / Math.max(1, remote.length - 1)),
      z: height,
    }),
  )
  return { nodes: points, links: [...placements, ...routes], local, peers }
}
