import { describe, expect, it } from 'vitest'
import { initial, project, type Item } from '../lab/geometry'
import { topology } from './network'
import { fabric, fabricScale } from './fabric'

function node(id: string, layer: 0 | 1): Item {
  return { id, layer, x: 1, y: 2, z: 3, source: 'fixture', label: id, group: 'demo' }
}
const hosts = [
  'edge-1',
  'compute-1',
  'region-a',
  'compute-2',
  'a',
  'b',
  'c',
  'd',
  'e',
  'f',
].map((s) => node('machine:' + s, 0))
const jobs = [
  'Demo Gateway',
  'a',
  'b',
  'Renderer',
  'c',
  'd',
  'e',
  'f',
  'g',
  'h',
  'i',
].map((s) => node('workload:' + s, 1))
const nodes = [...hosts, ...jobs, node('external:cloud', 1)]
const { links } = topology(
  nodes,
  [0, 0, 0, 1, 1, 2, 2, 2, 3].map((h, i) => ({
    kind: 'runs-on',
    from: jobs[i].id,
    to: hosts[h].id,
    source: 'fixture',
  })),
)

describe('Fabric', () => {
  it('keeps the map within both projection margins on rotation and resize', () => {
    const scene = fabric(nodes, links)
    for (const [w, h] of [
      [1056, 768],
      [375, 436],
      [320, 320],
    ]) {
      for (const yaw of [0, 0.19, Math.PI / 2, -2.3, 17]) {
        const scale = fabricScale(scene, yaw, w, h)
        for (const tilt of [0, 0.77]) {
          for (const n of scene) {
            const p = project(n, { ...initial, scale, yaw, tilt })
            expect(Math.abs(p.x)).toBeLessThanOrEqual(w / 2 - 75 + 1e-6)
            expect(Math.abs(p.y)).toBeLessThanOrEqual(h / 2 - 112 + 1e-6)
          }
        }
      }
    }
    expect(fabricScale([], 0, 0, 0)).toBe(1)
    expect(fabricScale(scene, 0, 0, 0)).toBe(0.06)
    expect(fabricScale(scene, 0, 9000, 9000)).toBe(2.5)
  })
  it('fans out thirty jobs without stacking them on the same arc', () => {
    const many = Array.from({ length: 30 }, (_, i) => node('workload:test' + i, 1))
    const list = [...hosts.slice(0, 2), ...many]
    const graph = topology(
      list,
      many.map((n) => ({
        kind: 'runs-on',
        from: n.id,
        to: hosts[0].id,
        source: 'fixture',
      })),
    )
    const scene = fabric(list, graph.links)
    expect(scene).toEqual(fabric([...list].reverse(), [...graph.links].reverse()))
    expect(scene.length).toBe(list.length)
    for (const tilt of [0, 0.77]) {
      const pts = scene.map((n) => project(n, { ...initial, yaw: 0, tilt }))
      for (const [i, a] of pts.entries()) {
        for (const b of pts.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(30)
      }
    }
  })
  it('remains stable across registry order and does not mutate or add objects', () => {
    const result = fabric(nodes, links)
    expect(result).toEqual(fabric([...nodes].reverse(), [...links].reverse()))
    expect(result.map((n) => n.id).sort()).toEqual(nodes.map((n) => n.id).sort())
    expect(nodes.every((n) => n.x === 1 && n.y === 2 && n.z === 3)).toBe(true)
    expect(fabric([], links)).toEqual([])
    expect(fabric([jobs[0]], links)).toEqual([{ ...jobs[0], x: 0, y: 178, z: 45 }])
  })
  it('keeps placed services within the fan radius and gaps on separate rows', () => {
    const points = new Map(fabric(nodes, links).map((n) => [n.id, n]))
    for (const link of links.filter((l) => l.kind === 'placement')) {
      const a = points.get(link.from)!,
        b = points.get(link.to)!
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(130)
    }
    expect(points.get(jobs[10].id)?.y).toBe(178)
    expect(points.get(hosts[8].id)?.y).toBe(242)
  })
  it.each([0, 0.77])('separates glyphs and 110px captions at tilt %f', (tilt) => {
    const points = fabric(nodes, links).map((n) => project(n, { ...initial, yaw: 0, tilt }))
    for (const [i, a] of points.entries()) {
      expect(Math.abs(a.x)).toBeLessThanOrEqual(360)
      expect(Math.abs(a.y)).toBeLessThanOrEqual(245)
      for (const b of points.slice(i + 1)) {
        const dx = Math.abs(a.x - b.x),
          dy = Math.abs(a.y - b.y)
        expect(Math.hypot(dx, dy)).toBeGreaterThan(45)
        expect(dx >= 110 || dy > 19).toBe(true)
      }
    }
  })
})
