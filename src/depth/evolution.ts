import type { Item } from '../lab/geometry'
import type { HistoryData, Moment } from './history'

const stamp = ({ at, rev }: { at: number; rev: string }) => at + ':' + rev
const project = (name: string) => 'project:' + name.toLowerCase()

export type CommitLog = Record<string, number[]>

// Exact timestamps may repeat. Each entry represents a commit, not a unique second.
export function commitCount(times: number[] | undefined, at: number) {
  if (!times) return 0
  let lo = 0, hi = times.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (times[mid] <= at) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function commitEvolution(count: number) {
  return Math.min(1, Math.log2(Math.max(1, count)) / 12)
}

// Structure reuses positioned items across frames. Copy each observed project
// so scrubbing back cannot expose later evidence, even after a removal.
export function evolveHistory(data: HistoryData, history: { all: Item[]; frames: Moment[] }, git?: CommitLog) {
  const registry = new Map(data.frames.map(f => [stamp(f), new Set(f.projects?.map(project))]))
  const origins = new Set(data.origins.map(o => stamp(o) + ':' + project(o.name)))
  const dates = new Map<string, Set<number>>()
  let previous = new Map<string, Item>()
  const frames = history.frames.map(frame => {
    const key = stamp(frame)
    const listed = registry.get(key)
    const items = frame.items.map(n => {
      if (!n.id.startsWith('project:')) return n
      const days = dates.get(n.id) ?? new Set<number>()
      // Other origin events can carry forward the visible project. Those
      // events are not independent observations of this project.
      if (listed?.has(n.id) || origins.has(key + ':' + n.id)) {
        days.add(Math.floor(frame.at / 86400))
        dates.set(n.id, days)
      }
      const count = commitCount(git?.[n.id], frame.at)
      if (!days.size && !count) return n
      // Never use the latest Git total to scale earlier frames.
      return {
        ...n,
        observedDays: days.size,
        evolution: count ? commitEvolution(count) : Math.min(1, Math.log2(days.size) / 6),
      }
    })
    const current = new Map(items.map(n => [n.id, n]))
    const added = frame.added.map(n => current.get(n.id) ?? n)
    const removed = frame.removed.map(n => previous.get(n.id) ?? n)
    previous = current
    return { ...frame, items, added, removed }
  })
  return { ...history, frames }
}
