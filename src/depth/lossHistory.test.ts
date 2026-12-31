import { expect, it } from 'vitest'
import type { Item } from '../lab/geometry'
import { structure, type Moment } from './history'
import { lossHistory } from './lossHistory'

const host = 'machine:edge'
function item(id: string, layer: 0 | 1): Item {
  return { id, label: id, layer, x: 0, y: 0, z: 0, group: 'test', source: 'registry' }
}
function frame(pairs: [string, string][] = []): Moment {
  return {
    at: 100,
    rev: 'r',
    title: '',
    coverage: [true, true, false],
    notes: [],
    items: [item(host, 0), item('machine:b', 0), item('w1', 1), item('w2', 1)],
    edges: pairs.map(([from, to]) => ({ from, to, kind: 'runs-on', source: 'host_now' })),
    added: [],
    removed: [],
    moves: [],
  }
}

it('distinguishes missing registries, absent machine and known zero from the first snapshot', () => {
  const missing = { ...frame(), coverage: [true, false, true] }
  const absent = { ...frame(), items: [item('machine:b', 0)] }
  const zero = frame([['w1', 'machine:b']])
  const rows = lossHistory([missing, missing, absent, zero, zero], host)
  expect(rows.map((r) => r.state)).toEqual(['missing', 'missing', 'absent', 'known', 'known'])
  expect(rows.map((r) => r.event)).toEqual([false, false, true, true, false])
  expect(rows[3]).toMatchObject({ lost: [], unknown: [item('w2', 1)], previous: null })
  expect(lossHistory([], host)).toEqual([])
})

it('compares names across a gap even when counts match, without treating the baseline as an addition', () => {
  const a = frame([
    ['w1', host],
    ['w2', 'machine:b'],
  ])
  const b = frame([
    ['w1', 'machine:b'],
    ['w2', host],
  ])
  const rows = lossHistory([a, { ...a, coverage: [false, true] }, b, a, a], host)
  expect(rows[0]).toMatchObject({ event: true, previous: null, added: [], released: [] })
  expect(rows[2]).toMatchObject({
    event: true,
    previous: 0,
    added: [item('w2', 1)],
    released: [item('w1', 1)],
  })
  expect(rows[2].moved).toEqual([{ load: item('w1', 1), host: item('machine:b', 0) }])
  expect(rows[3]).toMatchObject({
    event: true,
    previous: 2,
    added: [item('w1', 1)],
    released: [item('w2', 1)],
  })
  expect(rows[4]).toMatchObject({ event: false, previous: 3 })
})

it('deduplicates placements, distinguishes partial loss and ignores unrelated links and current targets', () => {
  const f = frame([
    ['w1', host],
    ['w1', host],
    ['w2', host],
    ['w2', 'machine:b'],
  ])
  f.items[2].targetHost = 'machine:b'
  f.edges.push({ from: 'w1', to: 'machine:b', kind: 'call', source: 'today' })
  const [row] = lossHistory([f], host)
  expect(lossHistory([frame([['w2', host]]), f], host)[1].moved).toEqual([])
  expect(row.lost).toEqual([item('w1', 1)])
  expect(row.unknown).toEqual([item('w2', 1)])
  expect(f.items[2].targetHost).toBe('machine:b')
})

it('does not claim a single move when a workload gains two other hosts', () => {
  const next = frame([
    ['w1', 'machine:b'],
    ['w1', 'machine:c'],
  ])
  next.items.push(item('machine:c', 0))
  const after = lossHistory([frame([['w1', host]]), next], host)[1]
  expect(after.released).toEqual([item('w1', 1)])
  expect(after.moved).toEqual([])
})

it('derives counts from the registry frames without importing present-day workloads', () => {
  const { frames } = structure(
    {
      origins: [],
      frames: [
        ['watch', 'gateway', 'caption'],
        ['watch', 'gateway'],
        ['watch', 'gateway', 'index'],
      ].map((names, i) => ({
        at: 20 - i,
        rev: String(i),
        projects: null,
        machines: ['edge'],
        workloads: names.map((name) => ({ name, host: 'edge' })),
      })),
    },
    [item('workload:today', 1)],
    {},
  )
  expect(lossHistory(frames, host).map((r) => r.lost.length)).toEqual([3, 2, 3])
})
