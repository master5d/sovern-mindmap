import { describe, it, expect } from 'vitest'
import { indexTree } from './tree'
import { fileGraph, initialLens, neighbourhood, page, pageSize, errorMessage } from './python'
import { origin, type Item } from '../lab/geometry'

const anchor: Item = {
  ...origin,
  id: 'project:atlas',
  label: 'Atlas',
  layer: 2,
  source: 'registry',
  group: 'core',
}
const selected = 'core/pkg/a.py'
const files = Array.from({ length: 19 }, (_, i) => 'core/tests/' + i + '.py')
const tree = indexTree(anchor, { root: 'core', files: [...files, selected], imports: [] })
const imports = files.map((from) => ({ from, to: selected, kind: 'conditional', line: 7 }))
const back = { from: selected, to: files[0], kind: 'static', line: 16 }
const graph = fileGraph(
  {
    version: 'v',
    files: [...tree.files],
    total: 20,
    parsed: 19,
    unresolved: 2,
    imports: [
      ...imports,
      imports[0],
      { ...imports[0], line: 8, kind: 'TYPE_CHECKING' },
      back,
      { ...back, to: 'core/not-indexed.py' },
    ],
  },
  tree,
  selected,
)

describe('Python neighbourhood', () => {
  it('groups witnesses by direction and reports partial coverage', () => {
    expect(graph.in).toHaveLength(19)
    expect(graph.out).toHaveLength(1)
    expect(graph.in[0].evidence).toEqual([
      { line: 7, kind: 'conditional' },
      { line: 8, kind: 'TYPE_CHECKING' },
    ])
    expect(graph.missing).toBe(1)
    expect(graph.unresolved).toBe(2)
  })
  it('shows a cyclic pair once with two arrows and filters other providers', () => {
    const both = neighbourhood(anchor, selected, graph, initialLens)
    expect(both.edges).toHaveLength(pageSize + 1)
    expect(both.items).toHaveLength(pageSize + 1)
    const outgoing = neighbourhood(anchor, selected, graph, { ...initialLens, filter: 'out' })
    expect(outgoing.edges).toEqual(graph.out)
    expect(outgoing.items.map((n) => n.id)).toEqual([selected, files[0]])
  })
  it('paginates independently and clamps stale pages after refresh', () => {
    const second = { ...initialLens, in: 1 }
    expect(page(graph, second, 'in').start).toBe(pageSize)
    expect(page(graph, second, 'out').start).toBe(0)
    expect(page(graph, { ...second, in: 25 }, 'in').routes).toHaveLength(1)
  })
  it('detects a removed selection even when there are no edges', () => {
    expect(() =>
      fileGraph(
        {
          version: 'next',
          files,
          total: files.length,
          parsed: files.length,
          unresolved: 0,
          imports: [],
        },
        tree,
        selected,
      ),
    ).toThrow()
  })
  it('keeps failure reasons distinct from a successful empty index', () => {
    expect(new Set(['git', 'python', 'timeout', 'index'].map(errorMessage)).size).toBe(4)
    expect(errorMessage('private content')).not.toContain('private')
  })
})
