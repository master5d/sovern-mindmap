import { expect, it } from 'vitest'
import { arrange } from '../lab/geometry'
import { commitCount, commitEvolution, evolveHistory } from './evolution'
import { structure, type HistoryData } from './history'

const day = 86400
const { items, slots } = arrange(['A', 'B'].map(label => ({
  id: 'project:' + label.toLowerCase(), label, group: 'product', layer: 2, source: 'registry',
})))
const sample = (at: number, projects: string[] | null) => ({
  at, rev: String(at), projects, machines: ['host'], workloads: null,
})

it.each([false, true])('evolves only on documented UTC dates, carpet=%s', carpet => {
  const data: HistoryData = {
    origins: [{ name: 'A', at: 1, rev: 'a' }, { name: 'B', at: day, rev: 'b' }],
    frames: [
      sample(2 * day, ['A', 'B']),
      sample(2 * day + 1, ['A']),
      sample(3 * day, null),
      sample(4 * day, ['B']),
      sample(5 * day, ['A', 'B']),
      sample(2 * day + 2, ['A', 'B']),
    ],
  }
  const history = structure(data, items, slots, carpet)
  const { frames } = evolveHistory(data, history)
  const a = frames.map(f => f.items.find(n => n.id === 'project:a'))
  expect(a.map(n => n?.observedDays)).toEqual([1, 1, 2, 2, undefined, undefined, 3, 3])
  expect(a[0]?.evolution).toBe(0)
  expect(a[2]?.evolution).toBeCloseTo(1 / 6)
  expect(a[6]?.evolution).toBeGreaterThan(a[2]!.evolution!)
  expect(frames[3].removed[0]).toBe(frames[2].items.find(n => n.id === 'project:b'))
  expect(frames[6].added[0]).toBe(a[6])
  expect(frames[6].items.find(n => n.id === 'machine:host')?.evolution).toBeUndefined()
  expect(history.frames.flatMap(f => f.items).every(n => n.evolution === undefined)).toBe(true)
})

it('caps the drawing without truncating the count', () => {
  const data = { origins: [], frames: Array.from({ length: 80 }, (_, i) => sample(i * day, ['A'])) }
  const { frames } = evolveHistory(data, structure(data, items, slots))
  expect(frames[79].items.find(n => n.id === 'project:a')).toMatchObject({ evolution: 1, observedDays: 80 })
})

it('preserves equal-second commits and bounds growth without truncating the count', () => {
  expect(commitCount(undefined, 10)).toBe(0)
  expect(commitCount([5, 10, 10, 11], 4)).toBe(0)
  expect(commitCount([5, 10, 10, 11], 10)).toBe(3)
  expect(commitCount([5, 10, 10, 11], 11)).toBe(4)
  expect(commitEvolution(4)).toBeCloseTo(1 / 6)
  expect(commitEvolution(5000)).toBe(1)
})

it('uses only Git commits through the frame, even on a backwards timestamp', () => {
  const data = { origins: [], frames: [1, 4, 2].map(n => sample(n * day, ['A', 'B'])) }
  const original = structure(data, items, slots)
  const git = { 'project:a': [day, day + 4, day * 3, day * 4, day * 5] }
  const { frames } = evolveHistory(data, original, git)
  const growth = (id: string) => frames.map(f => f.items.find(n => n.id === id)?.evolution)
  expect(growth('project:a')).toEqual([0, commitEvolution(4), commitEvolution(2)])
  expect(growth('project:b')).toEqual([0, 1 / 6, Math.log2(3) / 6])
  expect(original.frames.flatMap(f => f.items).every(n => n.evolution === undefined)).toBe(true)
})
