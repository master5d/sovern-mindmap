import { describe, it, expect } from 'vitest'
import { routes } from './routes'
import { codeRoot, indexTree } from './tree'
import type { Item } from '../lab/geometry'
const id = (name: string) => 'project:' + name
const edge = (a: string, b: string, kind = 'call') => ({
  from: id(a),
  to: id(b),
  kind,
  source: 'code:1',
})
const links = [
  edge('a', 'c'),
  edge('a', 'b'),
  edge('a', 'b', 'import'),
  edge('b', 'd'),
  edge('c', 'd'),
  edge('d', 'b'),
  edge('d', 'd'),
  edge('d', 'x', 'mention'),
  { ...edge('d', 'e'), to: 'node:other' },
]
describe('project routes', () => {
  it('keeps cycles once and groups duplicate evidence', () => {
    const r = routes(links, id('a'), { mode: 'Dependencies' })
    expect(r.edges).toHaveLength(5)
    expect([...r.distance.values()]).toEqual([0, 1, 1, 2])
  })
  it('follows impact upstream while keeping the original arrows', () => {
    const r = routes(links, id('d'), { mode: 'Impact' })
    expect(r.distance.get(id('a'))).toBe(2)
    expect(r.edges[0]).toEqual(edge('b', 'd'))
  })
  it('traces a stable shortest path in a diamond', () => {
    expect(routes(links, id('a'), { mode: 'Trace', target: id('d') }).edges).toEqual([
      edge('a', 'b'),
      edge('b', 'd'),
    ])
  })
  it('does not invent reverse paths or follow mentions', () => {
    for (const target of ['a', 'x'])
      expect(routes(links, id('d'), { mode: 'Trace', target: id(target) }).edges).toEqual([])
  })
  it('indexes tracked code from public project categories only', () => {
    const project: Item = {
      id: id('harbor'),
      layer: 2,
      group: 'product',
      label: 'Harbor',
      source: 'layout',
      x: 0,
      y: 0,
      z: 0,
    }
    expect(
      indexTree(project, {
        root: 'repo',
        files: ['repo/a.py', 'repo/app/b.ts'],
        imports: [],
      }).children.get('repo'),
    ).toHaveLength(2)
    for (const group of ['personal', 'knowledge']) expect(codeRoot({ ...project, group })).toBeNull()
    expect(codeRoot({ ...project, label: 'Harbor · bare' })).toBeNull()
  })
})
