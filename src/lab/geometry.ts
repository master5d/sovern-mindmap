export interface Entity {
  id: string
  label: string
  group: string
  layer: 0 | 1 | 2
  parent?: string
  targetHost?: string
  glyph?: string
  evolution?: number
  observedDays?: number
  freshness?: number
  external?: boolean
  source: string
}
export interface Link {
  from: string
  to: string
  kind: string
  source: string
}
export interface Snapshot {
  nodes: Entity[]
  edges: Link[]
  timestamp: string
  notes: string[]
  totalProjects: number
}
export interface Point {
  x: number
  y: number
  z: number
}
export type Item = Entity & Point & { carpet?: boolean; folderMark?: string }
export interface Camera {
  yaw: number
  tilt: number
  scale: number
  center: Point
}
export const iso = { yaw: -Math.PI / 4, tilt: Math.atan(Math.SQRT2) }
export const origin = { x: 0, y: 0, z: 0 }
export const initial: Camera = { ...iso, center: origin, scale: 1 }
export const layers = ['Машины', 'Нагрузки', 'Проекты']
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))

// Plane coordinates stay fixed. Project onto an orthonormal camera basis.
export function project(p: Point, c: Camera) {
  const x = p.x - c.center.x,
    y = p.y - c.center.y,
    z = p.z - c.center.z
  const a = Math.cos(c.yaw),
    b = Math.sin(c.yaw)
  return {
    x: (a * x - b * y) * c.scale,
    y: ((b * x + a * y) * Math.cos(c.tilt) - z * Math.sin(c.tilt)) * c.scale,
  }
}

export function pan(c: Camera, dx: number, dy: number): Camera {
  const u = dx / c.scale,
    v = dy / c.scale
  const a = Math.cos(c.yaw),
    b = Math.sin(c.yaw)
  return {
    ...c,
    center: {
      x: c.center.x - u * a - v * b * Math.cos(c.tilt),
      y: c.center.y + u * b - v * a * Math.cos(c.tilt),
      z: c.center.z + v * Math.sin(c.tilt),
    },
  }
}

export function fit(items: Point[], c: Camera, w: number, h: number): Camera {
  if (!items.length) return c
  const pts = items.map((p) => project(p, { ...c, scale: 1, center: origin }))
  const bounds = (v: number[]) => [Math.min(...v), Math.max(...v)]
  const [l, r] = bounds(pts.map((p) => p.x)),
    [t, b] = bounds(pts.map((p) => p.y))
  const scale = clamp(Math.min(w / (r - l + 114), h / (b - t + 114)), 0.08, 4)
  return { ...pan({ ...c, center: origin, scale: 1 }, -(l + r) / 2, -(t + b) / 2), scale }
}

// Slots grow outwards on a square spiral. Reserve existing slots before
// assigning new IDs, so a new alphabetically earlier project cannot displace one.
const sites: Record<string, number[]> = {
  core: [0, 0],
  product: [-206, 0],
  personal: [180, 0],
  knowledge: [0, 158],
  spike: [0, -158],
  showcase: [156, 142],
  history: [-360, 180],
  machine: [54, -16],
  workload: [-30, 26],
}
function spiral(n: number) {
  let x = 0,
    y = 0,
    dx = 1,
    dy = 0
  for (let i = 0; i < n; i++) {
    x += dx
    y += dy
    if (x === y || (x < 0 && x === -y) || (x > 0 && x === 1 - y)) [dx, dy] = [-dy, dx]
  }
  return [x, y]
}
export type Slots = Record<string, number>
export function arrange(nodes: Entity[], previous: Slots = {}) {
  const slots: Slots = Object.create(null)
  const used = new Set<string>()
  const key = (n: Entity) => JSON.stringify([n.group, n.id])
  // Keep ISO positions for absent IDs. A returning project must not reclaim
  // a slot already taken by another entity during its absence.
  const active = new Set(nodes.map(key))
  for (const [name, slot] of Object.entries(previous)) {
    if (active.has(name) || !Number.isInteger(slot) || slot < 0 || slot >= 10000) continue
    try {
      const pair: unknown = JSON.parse(name)
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(p => typeof p === 'string')) continue
      slots[name] = slot
      used.add(pair[0] + ':' + slot)
    } catch { /* skip invalid keys from legacy storage */ }
  }
  const ordered = [...nodes].sort(
    (a, b) => Number(key(b) in previous) - Number(key(a) in previous) || a.id.localeCompare(b.id, 'en'),
  )
  const items: Item[] = ordered.map((n) => {
    const saved = previous[key(n)]
    let slot = Number.isInteger(saved) && saved >= 0 && saved < 10000 ? saved : 0
    while (used.has(n.group + ':' + slot)) slot++
    used.add(n.group + ':' + slot)
    slots[key(n)] = slot
    const [x, y] = sites[n.group] ?? [-220, 180]
    const [u, v] = spiral(slot)
    const pitch = [68, 54, 42][n.layer]
    return { ...n, x: x + u * pitch, y: y + v * pitch, z: (n.layer - 1) * 184 }
  })
  items.sort((a, b) => a.id.localeCompare(b.id, 'en'))
  return { items, slots }
}
