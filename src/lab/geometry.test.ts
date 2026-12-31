import { describe, expect, it, vi } from 'vitest'
import { arrange, fit, initial, origin, pan, project, type Entity } from './geometry'
import { scene } from './scene'

const nodes: Entity[] = Array.from({ length: 49 }, (_, i) => ({
  id: String(i),
  label: 'Project ' + i,
  layer: 2,
  group: 'product',
  source: 'test',
}))

describe('Lab View', () => {
  it('keeps slots across reloads, insertions and reordered inputs', () => {
    const first = arrange(nodes)
    expect(arrange([...nodes].reverse())).toEqual(first)
    const next = arrange([{ ...nodes[0], id: '-1' }, ...nodes], first.slots)
    expect(next.items.filter((n) => n.id !== '-1')).toEqual(first.items)
    expect(new Set(next.items.map((n) => [n.x, n.y].join())).size).toBe(50)
  })

  it('preserves the focus during rotation and pans in screen pixels', () => {
    const center = { x: 5, y: 82, z: 21 }
    for (const tilt of [0, 0.5, 1.5]) {
      const c = { ...initial, center, tilt, scale: 2.4 }
      expect(project(center, c)).toEqual({ x: 0, y: 0 })
      const p = project(center, pan(c, -27, 19))
      expect(p.x).toBeCloseTo(-27)
      expect(p.y).toBeCloseTo(19)
    }
  })

  it('fits the whole group within the viewport', () => {
    const { items } = arrange(nodes)
    const c = fit(items, initial, 480, 360)
    for (const n of items) {
      expect(Math.abs(project(n, c).x)).toBeLessThan(240)
      expect(Math.abs(project(n, c).y)).toBeLessThan(180)
    }
  })

  it('picks only drawn project segments and highlights both ends across camera changes', () => {
    const items = [
      [-100, 0],
      [100, 0],
      [0, -100],
      [0, 100],
      [-100, 100],
      [100, 100],
    ].map(([x, y], i) => ({
      ...nodes[i],
      id: 'project:' + i,
      x,
      y,
      z: 0,
    }))
    const links = [0, 2, 4].map((i) => ({
      from: items[i].id,
      to: items[i + 1].id,
      source: 'test',
      kind: i === 4 ? 'mention' : 'call',
    }))
    const view = scene(items, links)
    const labels: string[] = []
    const ctx = new Proxy({} as CanvasRenderingContext2D, {
      get: (_, key) => {
        if (key === 'measureText') return () => ({ width: 50 })
        if (key === 'fillText') return (text: string) => labels.push(text)
        return () => {}
      },
    })
    const a = 'project:0→project:1',
      b = 'project:2→project:3'
    const flat = { ...initial, yaw: 0, tilt: 0 }
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) })
    try {
      view.render(ctx, flat, 800, 600, 2, '', '', -1, 0.67)
      expect(view.hitEdges(-60, 13)).toEqual([a])
      expect(view.hitEdges(30, 13)).toEqual([])
      view.render(ctx, flat, 800, 600, 2, '', '', -1, 1, [], false, undefined, a)
      expect(labels).toEqual(['Project 0', 'Project 1'])
      expect(view.hitEdges(-18, 13)).toEqual([a, b])
      expect(view.hitEdges(-17, 16)).toEqual([b, a])
      expect(view.hitEdges(80, 13)).toEqual([a])
      expect(view.hitEdges(30, 114)).toEqual([])
      expect(view.hitEdges(30, 19)).toEqual([a])
      expect(view.hitEdges(30, 20)).toEqual([])
      view.render(ctx, flat, 800, 600, 2, '', '', -1, 1, [], false, new Set([b]))
      expect(view.hitEdges(-18, 13)).toEqual([b])
      const rotated = pan({ ...initial, scale: 1.7 }, 42, -50)
      view.render(ctx, rotated, 800, 600, 2, '', '', -1, 1)
      const q = project({ x: 40, y: 13, z: 30 }, rotated)
      expect(view.hitEdges(q.x, q.y)).toContain(a)
      view.render(ctx, rotated, 800, 600, 2, '', '', 1, 1)
      expect(view.hitEdges(q.x, q.y)).toEqual([])
      view.render(ctx, flat, 800, 600, 2, '', '', -1, 1, [], true)
      expect(view.hitEdges(-18, 13)).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('returns all overlapping layers, never construction marks or filtered nodes', () => {
    const items = [
      { ...nodes[0], ...origin },
      { ...nodes[1], ...origin, layer: 0 as const, z: -100 },
    ]
    const view = scene(items, [])
    const ctx = new Proxy({} as CanvasRenderingContext2D, { get: () => () => {} })
    const old = globalThis.document
    const stub = { createElement: () => ({ getContext: () => ctx }) }
    Object.defineProperty(globalThis, 'document', { value: stub, configurable: true })
    try {
      const render = (layer: number) =>
        view.render(ctx, { ...initial, tilt: 0 }, 800, 600, 1, '', '', layer, 1)
      render(-1)
      expect(view.hit(0, 0)).toHaveLength(2)
      expect(view.hit(40, 0)).toHaveLength(0)
      render(2)
      expect(view.hit(0, 0)).toEqual([items[0]])
    } finally {
      Object.defineProperty(globalThis, 'document', { value: old, configurable: true })
    }
  })
})
