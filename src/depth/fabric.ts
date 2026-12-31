import { clamp, initial, project, type Item } from '../lab/geometry'
import type { NetLink } from './network'

/** Fit around the origin, reserving the controls and labels in both projections. */
export function fabricScale(nodes: readonly Item[], yaw: number, w: number, h: number): number {
  if (!nodes.length) return 1
  let x = 1,
    y = 1
  for (const tilt of [0, 0.77]) {
    const camera = { ...initial, tilt, yaw }
    for (const node of nodes) {
      const p = project(node, camera)
      x = Math.max(x, Math.abs(p.x))
      y = Math.max(y, Math.abs(p.y))
    }
  }
  return clamp(Math.min((w / 2 - 75) / x, (h / 2 - 112) / y), 0.06, 2.5)
}

/** Fans represent service placement only. Spacing carries no site or distance semantics. */
export function fabric(nodes: readonly Item[], links: readonly NetLink[]): Item[] {
  const ordered = [...nodes].sort((a, b) => a.id.localeCompare(b.id, 'en'))
  const machines = ordered.filter((n) => n.layer === 0)
  const services = ordered.filter((n) => n.layer !== 0 && n.id !== 'external:cloud')
  const hosted = new Map(machines.map((m) => [m.id, [] as Item[]]))
  const routed = new Set(links.filter((l) => l.kind === 'route').flatMap((l) => [l.from, l.to]))
  const gaps: Item[] = []
  for (const node of services) {
    const homes = links
      .filter((l) => l.kind === 'placement' && l.from === node.id && hosted.has(l.to))
      .map((l) => l.to)
      .sort()
    // Multi-host services have one glyph. All placement edges still render.
    const group = hosted.get(homes[0]) ?? gaps
    group.push(node)
  }
  const groups = machines.map((host) => {
    const children = hosted.get(host.id)!
    children.sort((a, b) => Number(routed.has(b.id)) - Number(routed.has(a.id)))
    return { host, children, route: children.some((n) => routed.has(n.id)) }
  })
  const fans = groups
    .filter((g) => g.children.length)
    .sort((a, b) => Number(b.route) - Number(a.route) || b.children.length - a.children.length)
  const free = groups.filter((g) => !g.children.length).map((g) => g.host)
  const result: Item[] = []
  function place(node: Item, x: number, y: number) {
    result.push({ ...node, x, y, z: node.layer === 0 ? -45 : 45 })
  }
  function row(items: Item[], y: number, gap: number) {
    const step = Math.min(gap, 690 / Math.max(1, items.length - 1))
    items.forEach((n, i) => place(n, (i - (items.length - 1) / 2) * step, y))
  }
  // Expand crowded groups into concentric arcs of 5, 10, 15... services.
  // Give each pair of groups a dedicated band, away from unplaced items.
  if (fans.length > 4 || fans.some((g) => g.children.length > 6)) {
    const bands: number[] = []
    for (const [i, { children }] of fans.entries()) {
      const band = Math.floor(i / 2)
      const rings = Math.ceil((Math.sqrt(1 + (8 * children.length) / 5) - 1) / 2)
      bands[band] = Math.max(bands[band] ?? 0, rings * 86)
    }
    const top = -bands.reduce((sum, radius) => sum + radius + 144, 0) / 2
    let y = top
    fans.forEach(({ host, children }, index) => {
      const radius = bands[Math.floor(index / 2)]
      if (index % 2 === 0) y += radius + 144
      const side = index % 2 ? 1 : -1
      const x = index % 2 === 0 && index === fans.length - 1 ? 0 : side * (radius + 55)
      place(host, x, y)
      for (let start = 0, ring = 1; start < children.length; ring++) {
        const count = Math.min(5 * ring, children.length - start)
        for (let i = 0; i < count; i++) {
          const angle = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2.5
          place(
            children[start + i],
            x + side * ring * 86 * Math.sin(angle),
            y - ring * 86 * Math.cos(angle),
          )
        }
        start += count
      }
    })
    row(
      ordered.filter((n) => n.id === 'external:cloud'),
      top + 50,
      140,
    )
    row(gaps, y + 156, 150)
    row(free, y + 228, 138)
    return result
  }
  // Orient linked services towards the centre.
  const rows = Math.max(2, Math.ceil(fans.length / 2))
  fans.forEach(({ host, children }, index) => {
    const r = Math.floor(index / 2)
    const side = index % 2 ? 1 : -1
    const x = side * (r ? 230 : 193)
    const y = -151 + (265 * r) / (rows - 1)
    place(host, x, y)
    children.forEach((child, i) => {
      const fraction = children.length === 1 ? (r ? 1 : 0) : i / (children.length - 1)
      const angle = (fraction - 0.5) * 2.5
      place(child, x + side * 130 * Math.sin(angle), y - ((r ? 96 : 85) * Math.cos(angle) * 2) / rows)
    })
  })
  row(
    ordered.filter((n) => n.id === 'external:cloud'),
    -236,
    140,
  )
  row(gaps, 178, 150)
  row(free, 242, 138)
  return result
}
