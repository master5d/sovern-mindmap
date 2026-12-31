import { describe, expect, it } from 'vitest'
import { structure, appendSample, type HistoryData } from './history'
import { arrange } from '../lab/geometry'

const { items, slots } = arrange([
  { id: 'project:p', label: 'P', group: 'product', layer: 2, source: 'registry' },
])
const first = {
  at: 10,
  rev: '1',
  projects: ['P'],
  machines: ['a', 'b'],
  workloads: [{ name: 'job', host: 'a' }],
}
function build(frames: HistoryData['frames']) {
  return structure({ frames, origins: [{ name: 'P', at: 1, rev: 'origin' }] }, items, slots).frames
}
describe('Timeline', () => {
  it('separates origins from registry baseline and keeps parent order with clock skew', () => {
    const frames = build([first, { ...first, rev: '2', at: 9, machines: ['b', 'a'] }])
    expect(frames.map((f) => f.rev)).toEqual(['origin', '1', '2'])
    expect(frames[0].coverage).toEqual([false, false, true])
    expect(frames[0].added[0].id).toBe('project:p')
    expect(frames[1].added).toHaveLength(0)
    expect(frames[2].moves).toHaveLength(0)
    expect(frames[2].items).toEqual(frames[1].items)
  })
  it('marks confirmed changes only and keeps coordinates', () => {
    const [, a, b, c] = build([
      first,
      { ...first, at: 11, projects: [], machines: ['b', 'c'], workloads: [{ name: 'job', host: 'b' }] },
      { ...first, at: 12 },
    ])
    expect(b.removed.map((n) => n.id)).toEqual(['machine:a', 'project:p'])
    expect(b.added.map((n) => n.id)).toEqual(['machine:c'])
    expect(b.moves.map((m) => [m.from.id, m.to.id])).toEqual([['machine:a', 'machine:b']])
    expect(c.items).toEqual(a.items)
  })
  it('does not infer removal or creation across missing sources', () => {
    const frames = build([
      first,
      { ...first, at: 12, projects: null, machines: null, workloads: null },
      { ...first, at: 13 },
    ])
    expect(frames[2].removed).toEqual([])
    expect(frames[3].added).toEqual([])
    expect(frames[3].moves).toEqual([])
  })
  it('keeps up to one hour and 240 samples with explicit source failures', () => {
    const empty = { at: 0, sessions: null, nodes: null }
    const rows = Array.from({ length: 240 }, (_, i) => ({ ...empty, at: i + 1 }))
    expect(appendSample(rows, empty, 241)).toHaveLength(240)
    expect(appendSample(rows, empty, 3840)).toEqual([{ ...empty, at: 3840 }])
  })
})
