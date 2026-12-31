import { afterEach, describe, expect, it, vi } from 'vitest'
import { initial, project, type Item } from '../lab/geometry'
import { scene } from '../lab/scene'
import { expand, indexTree } from './tree'
import { outline, seal } from './motif'

const flat = { ...initial, tilt: 0, yaw: 0 }
function folders(label: string, carpet = true) {
  const anchor: Item = {
    id: 'project:' + label.toLowerCase(),
    label,
    group: 'product',
    layer: 2,
    source: 'test',
    x: 0,
    y: 0,
    z: 0,
    carpet,
  }
  const tree = indexTree(anchor, { root: 'repo', files: ['repo/scripts/app.ts'], imports: [] })
  const [root, folder] = expand({ tree, dir: 'repo', anchor }, '').items
  const [nested, file] = expand({ tree, dir: folder.id, anchor: folder }, '').items
  return { root, folder, nested, file }
}

function canvas() {
  const labels: string[] = []
  const opacity: number[] = []
  const lines: [number, number][] = []
  const context = () =>
    new Proxy({} as CanvasRenderingContext2D, {
      get: (target, key) => {
        if (key === 'measureText') return () => ({ width: 50 })
        if (key === 'lineTo') return (x: number, y: number) => lines.push([x, y])
        if (key === 'fillText') return (text: string) => labels.push(text)
        if (key === 'drawImage') return () => opacity.push(target.globalAlpha)
        return Reflect.get(target, key) ?? (() => {})
      },
    })
  vi.stubGlobal('document', { createElement: () => ({ getContext: context }) })
  return { ctx: context(), labels, lines, opacity }
}

afterEach(() => vi.unstubAllGlobals())
describe('Carpet landmarks', () => {
  it('inherits the owner silhouette without changing path identity or ordinary folders', () => {
    const a = folders('Library')
    const b = folders('horizon')
    expect(a.folder.glyph).toBe('repo/scripts')
    expect(a.folder.glyph).toBe(b.folder.glyph)
    expect(a.root.glyph).toBe('project:library')
    expect(a.nested.folderMark).toBe(a.root.glyph)
    expect(a.file.folderMark).toBeUndefined()
    expect(folders('Library', false).folder.folderMark).toBeUndefined()
    for (const size of [4, 16, 95]) {
      const box = outline(a.folder.folderMark!, size)
      const petals = outline(b.folder.folderMark!, size)
      expect(box).toHaveLength(4)
      expect(petals).toHaveLength(12)
      for (const [x, y] of [...box, ...petals]) expect(Math.hypot(x, y)).toBeLessThanOrEqual(size + 1e-6)
    }
  })
  it('draws only a monochrome contour when small, with identical picking before and after zoom', () => {
    for (const [projectId, corners] of [
      ['Library', 4],
      ['horizon', 12],
    ] as const) {
      const { ctx, lines } = canvas()
      const { folder } = folders(projectId)
      const view = scene([folder], [], true)
      const tiny = { ...flat, scale: 0.25 }
      view.render(ctx, tiny, 800, 600, 1, '', '', -1, 1)
      // Depth group brackets are drawn on the parent canvas. The final path
      // belongs to the sprite; there is no inner glyph at 4 CSS px.
      expect(lines.slice(-corners)).toEqual(outline(folder.folderMark!, 4))
      const p = project(folder, tiny)
      expect(view.hit(p.x + 9, p.y)).toEqual([folder])
      expect(view.hit(p.x + 10, p.y)).toEqual([])
      view.render(ctx, flat, 800, 600, 1, '', '', -1, 1)
      const q = project(folder, flat)
      expect(view.hit(q.x + 16, q.y)).toEqual([folder])
      expect(view.hit(q.x + 17, q.y)).toEqual([])
    }
  })
  it('limits axis labels and emphasis to marked nodes in 2D, overriding hover and routes', () => {
    const { ctx, labels, opacity } = canvas()
    const a = { ...folders('Library').root, id: 'project:library', label: 'Library', x: -100 }
    const b = { ...a, id: 'project:horizon', label: 'horizon', x: 100 }
    const view = scene([a, b], [{ from: a.id, to: b.id, kind: 'call', source: 'test' }])
    const edge = a.id + '→' + b.id
    view.render(
      ctx,
      flat,
      800,
      600,
      1,
      b.id,
      b.id,
      -1,
      1,
      [],
      false,
      new Set([edge]),
      edge,
      new Set([a.id]),
    )
    expect(labels).toEqual(['Library'])
    expect(opacity).toEqual([1, 0.21])
    expect(view.hitEdges(-60, 13)).toEqual([])
    expect(view.hit(100, 0)).toEqual([b])
    view.render(ctx, flat, 800, 600, 1, '', '', -1, 1, [], false, undefined, undefined, new Set())
    expect(view.hitEdges(-60, 13)).toEqual([edge])
  })
})

describe('project provenance', () => {
  it('distinguishes same-name files without changing their path or hit target', () => {
    const a = folders('Library', false)
    const b = folders('Horizon', true)
    expect(a.file.id).toEqual(b.file.id)
    expect(seal(a.root.glyph!, 12)).not.toEqual(seal(b.root.glyph!, 12))
    const zoom = { ...flat, scale: 1.5 }
    const at = project(a.file, zoom)
    for (const enabled of [true, false]) {
      const { ctx } = canvas()
      const graph = scene([a.file], [], true, enabled, a.root.glyph)
      graph.render(ctx, zoom, 800, 600, 1, a.file.id, '', -1, 1)
      expect(graph.hit(at.x, at.y)).toEqual([a.file])
    }
  })
  it('keeps the same motif in different projections and at different scales', () => {
    const iso = folders('Library', false)
    const carpet = folders('Library', true)
    const large = seal(iso.root.glyph!, 20)
    expect(large.map(([x, y]) => [x / 2, y / 2])).toEqual(seal(carpet.root.glyph!, 10))
  })
})
