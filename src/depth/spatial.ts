import type { Item } from '../lab/geometry'
import { weave } from './weave'

type Seat = Pick<Item, 'layer' | 'x' | 'y'>
export type Seats = Record<string, Seat>
export type CarpetPlan = { version: 1; revision: number; seats: Seats }
const radii = [138, 228, 360]
const reserve = [166, 260, 302]
const tau = Math.PI * 2

export function decodePlan(raw: string | null): CarpetPlan | undefined {
  if (raw === null) return
  const plan = JSON.parse(raw) as CarpetPlan
  if (plan?.version !== 1 || !Number.isSafeInteger(plan.revision) || plan.revision < 0 ||
      !plan.seats || typeof plan.seats !== 'object' || Array.isArray(plan.seats))
    throw Error('Unknown carpet layout')
  const seats: Seats = Object.create(null)
  const used = new Set<string>()
  for (const [key, seat] of Object.entries(plan.seats)) {
    const { x, y, layer } = seat
    const point = [x, y].join(',')
    if (![0, 1, 2].includes(layer) || !Number.isFinite(x) || !Number.isFinite(y) ||
        Math.abs(Math.hypot(x, y) - radii[layer]) > 59 || used.has(point) || !key)
      throw Error('Invalid carpet position')
    used.add(point)
    seats[key] = { layer, x, y }
  }
  return { version: 1, revision: plan.revision, seats }
}

// Try the widest gap on the original ring first. Dense rings get a parallel
// track. Neither a new neighbour nor a removal can move a reserved seat.
function vacant(layer: Item['layer'], taken: Seat[]): Seat {
  const floor = [56, 48, 44][layer]
  let best = { layer, x: 0, y: 0 }
  let clearance = -1
  const steps = Math.max(192, taken.length * 2 + 1)
  for (const radius of [radii[layer], reserve[layer]]) {
    for (let i = 0; i < steps; i++) {
      const angle = tau * (i / steps - 1 / 8)
      const x = radius * Math.cos(angle), y = radius * Math.sin(angle)
      let d = Infinity
      for (const other of taken) {
        d = Math.min(d, (other.x - x) ** 2 + (other.y - y) ** 2)
        if (d <= clearance) break
      }
      if (d > clearance) {
        best = { layer, x, y }
        clearance = d
      }
    }
    if (clearance >= floor * floor) break
  }
  return best
}

export function placeCarpet(items: Item[], prior?: CarpetPlan) {
  const seats: Seats = Object.assign(Object.create(null), prior?.seats)
  const taken = Object.values(seats)
  const seeded = new Set(taken.map(s => s.layer))
  // Start each layer at exactly its pre-v3.6 coordinates, including staggering.
  const placed = weave(items).map(n => {
    const old = seats[n.id]
    if (old?.layer === n.layer) return { ...n, x: old.x, y: old.y }
    const seat = seeded.has(n.layer) ? vacant(n.layer, taken) : { x: n.x, y: n.y, layer: n.layer }
    seats[n.id] = seat
    taken.push(seat)
    return { ...n, ...seat }
  })
  const plan: CarpetPlan = { version: 1, revision: prior?.revision ?? 0, seats }
  return { items: placed, plan }
}

// Never let a stale tab overwrite a newer compaction or write an incomplete
// layout on top of a damaged record. Storage errors remain visible in the UI.
export function storePlan(store: Storage, key: string, expected: string | null, plan: CarpetPlan) {
  const next = JSON.stringify(plan)
  const current = store.getItem(key)
  if (current !== next) {
    if (current !== expected) throw Error('Carpet changed in another tab')
    store.setItem(key, next)
  }
  return next
}
