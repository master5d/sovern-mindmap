import type { Item } from '../lab/geometry'
import type { Moment } from './history'

export interface Loss {
  state: 'missing' | 'absent' | 'known'
  lost: Item[]
  unknown: Item[]
  added: Item[]
  released: Item[]
  moved: { load: Item; host: Item }[]
  previous: number | null
  event: boolean
}

/** Compare in first-parent order, even across gaps and non-monotonic timestamps. */
export function lossHistory(frames: readonly Moment[], machine: string): Loss[] {
  const result: Loss[] = []
  let previous: number | null = null
  for (const frame of frames) {
    const machines = new Set(frame.items.filter((n) => n.layer === 0).map((n) => n.id))
    const state =
      !frame.coverage[0] || !frame.coverage[1] ? 'missing' : machines.has(machine) ? 'known' : 'absent'
    const last = result[result.length - 1]
    const row: Loss = {
      state,
      lost: [],
      unknown: [],
      added: [],
      released: [],
      moved: [],
      previous: state === 'known' ? previous : null,
      event: last ? last.state !== state : state === 'known',
    }
    if (state === 'known') {
      const hosts = new Map<string, Set<string>>()
      for (const { from, to, kind } of frame.edges) {
        if (kind !== 'runs-on') continue
        const group = hosts.get(from) ?? new Set<string>()
        group.add(to)
        hosts.set(from, group)
      }
      for (const n of frame.items) {
        if (n.layer !== 1) continue
        const group = hosts.get(n.id)
        // Display coordinates may come from today's map. Never copy its target host into history.
        const item = { ...n }
        delete item.targetHost
        if (
          !group ||
          [...group].some((id) => !machines.has(id)) ||
          (group.has(machine) && group.size > 1)
        )
          row.unknown.push(item)
        else if (group.has(machine)) row.lost.push(item)
      }
      if (previous !== null) {
        const prior = result[previous].lost
        const before = new Set(prior.map((n) => n.id))
        const after = new Set(row.lost.map((n) => n.id))
        row.added = row.lost.filter((n) => !before.has(n.id))
        row.released = prior.filter((n) => !after.has(n.id))
        for (const old of row.released) {
          const group = hosts.get(old.id)
          if (group?.size !== 1 || group.has(machine)) continue
          const host = frame.items.find((n) => n.layer === 0 && group.has(n.id))
          const load = frame.items.find((n) => n.id === old.id)
          if (host && load) row.moved.push({ host, load })
        }
        row.event ||= row.added.length > 0 || row.released.length > 0
      }
      previous = result.length
    }
    result.push(row)
  }
  return result
}
