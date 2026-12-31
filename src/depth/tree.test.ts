import { describe, expect, it } from 'vitest'
import { category, expand, indexTree, type SourceTree } from './tree'
import { iso, origin, project, type Item } from '../lab/geometry'

const anchor: Item = {
  id: 'project:canvas',
  group: 'product',
  source: 'registry',
  label: 'Canvas',
  layer: 2,
  ...origin,
}
const data: SourceTree = {
  root: 'src',
  files: [
    'src/App.tsx',
    'src/lab/art.ts',
    'src/lab/scene.ts',
    'src/lab/lab.css',
    'src/lab/a.test.ts',
    'src/lab/view.tsx',
    'src/lab/geometry.ts',
  ],
  imports: [
    { from: 'src/App.tsx', to: 'src/lab/view.tsx', line: 8, kind: 'dynamic' },
    { from: 'src/lab/view.tsx', to: 'src/lab/scene.ts', line: 3, kind: 'static' },
    { from: 'src/lab/scene.ts', to: 'src/lab/art.ts', line: 1, kind: 'static' },
  ],
}

describe('project depth', () => {
  it('keeps collapsed branches small and the original central glyph stable', () => {
    const tree = indexTree(anchor, data)
    const root = expand({ tree, anchor, dir: 'src' }, '')
    expect(root.items.map((n) => n.id)).toEqual(['src', 'src/lab', 'src/App.tsx'])
    expect(root.items[0].glyph).toBe(anchor.id)
    expect(root.edges).toHaveLength(0)
    expect(category(tree, 'src/lab/a.test.ts')).toBe('тест')
    expect(category(tree, 'src/lab/lab.css')).toBe('стили')
  })
  it('shows only adjacent edges, with external callers outside the folder in both views', () => {
    const tree = indexTree(anchor, data)
    const { items, edges } = expand({ tree, anchor, dir: 'src/lab' }, 'src/lab/view.tsx')
    expect(edges.map((e) => e.source)).toEqual(['src/App.tsx:8', 'src/lab/view.tsx:3'])
    const caller = items.find((n) => n.external)!
    expect(caller.parent).toBe('src')
    expect(caller.x).toBeGreaterThan(Math.max(...items.filter((n) => !n.external).map((n) => n.x)) + 22)
    for (const view of [iso, { tilt: 0, yaw: 0 }]) {
      const cam = { ...view, center: origin, scale: 1 }
      const a = project(caller, cam)
      for (const n of items.filter((n) => !n.external)) {
        const b = project(n, cam)
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(40)
      }
    }
  })
  it('indexes a large directory without duplicate slots or unrelated edges', () => {
    const tree = indexTree(anchor, {
      root: 'src',
      files: Array.from({ length: 500 }, (_, i) => 'src/f' + i + '.ts'),
      imports: [],
    })
    const { items } = expand({ tree, anchor, dir: 'src' }, '')
    expect(new Set(items.map((p) => p.x + ',' + p.y)).size).toBe(501)
  })
  it('refuses unknown projects, empty trees and foreign paths', () => {
    expect(() => indexTree({ ...anchor, id: 'project:other' }, data)).toThrow()
    for (const files of [[], ['src/../private'], ['other/config']])
      expect(() => indexTree(anchor, { ...data, files })).toThrow()
  })
})
