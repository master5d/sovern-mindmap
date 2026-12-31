import { describe, it, expect, vi } from 'vitest'
import { initial, project, type Item } from '../lab/geometry'
import { blossom } from './loom'
import { pillarPath } from './ornament'
import { anchors, carpetFit, changeTilt, tapestry, weave } from './weave'

it('keeps a focused file on screen across projection changes at high zoom', () => {
  const file = { x: 15, y: 18, z: 184 }
  const flat = { ...initial, scale: 4, tilt: 0 }
  const iso = changeTilt(flat, initial.tilt, file)
  for (const c of [iso, changeTilt(iso, 0, file)]) {
    expect(project(file, c).y).toBeCloseTo(project(file, flat).y)
    expect(project(file, c).x).toBeCloseTo(project(file, flat).x)
    expect(c.scale).toBe(flat.scale)
    expect(c.yaw).toBe(flat.yaw)
  }
})

const example: Item[] = [10, 11, 49].flatMap((count, layer) =>
  Array.from({ length: count }, (_, i) => ({
    id: ['machine', 'workload', 'project'][layer] + ':' + i,
    layer: layer as 0 | 1 | 2,
    group: 'demo',
    source: 'example',
    label: String(i),
    x: i,
    y: i,
    z: 0,
  })),
)
describe('Lab View carpet', () => {
  it('preserves source slots and metadata while mapping real counts to disjoint rings', () => {
    const flat = { ...initial, tilt: 0 }
    const woven = weave(example)
    expect(weave([...example].reverse())).toEqual(woven)
    expect(weave(woven)).toEqual(woven)
    expect(example[0]).toMatchObject({ x: 0, y: 0, z: 0 })
    expect(woven).toHaveLength(70)
    for (const n of woven) {
      const p = project(n, flat)
      expect(n.z).toBe(184 * (n.layer - 1))
      expect(Math.abs(Math.hypot(n.x, n.y) - [138, 228, 360][n.layer])).toBeLessThan(13)
      for (const other of woven) {
        if (n === other) continue
        const q = project(other, flat)
        expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeGreaterThan(40)
      }
    }
  })
  it('keeps all anchors inside the fit through projection changes and collapses them in 2D', () => {
    const w = 980,
      h = 610
    const c = carpetFit(initial, w, h)
    for (const tilt of [0, 0.4, initial.tilt, 1.52]) {
      for (const yaw of [0, 0.7, initial.yaw, Math.PI]) {
        const view = { ...c, tilt, yaw }
        expect(carpetFit(view, w, h)).toEqual(view)
        const points = anchors(view, -1)
        expect(points.length).toBe(tilt ? 9 : 3)
        expect(anchors(view, 2).map((n) => n.index)).toEqual([0, 1, 2])
        points.forEach(({ x, y }) => {
          expect(Math.abs(x)).toBeLessThan(w / 2 - 60)
          expect(Math.abs(y)).toBeLessThan(h / 2 - 34)
        })
      }
    }
  })
  it('renders the three captions once and uses the same hit coordinates at high DPI', () => {
    const canvas = document.createElement('canvas')
    const arc = vi.fn(),
      fillText = vi.fn(),
      clearRect = vi.fn()
    const ctx = new Proxy(
      { canvas, arc, fillText, clearRect, measureText: () => ({ width: 120 }) },
      { get: (t, k) => Reflect.get(t, k) ?? (() => {}) },
    ) as unknown as CanvasRenderingContext2D
    const c = carpetFit(initial, 1100, 720)
    tapestry(ctx, weave(example), c, 1100, 720, 2, -1, 2, 1)
    expect(canvas.width).toBe(2200)
    expect(canvas.height).toBe(1440)
    expect(clearRect).toHaveBeenCalledOnce()
    expect(fillText.mock.calls.map((call) => call[0])).toEqual([
      'INTENT',
      'PRINCIPLES',
      'ROADMAP · DRAFT',
    ])
    expect(arc.mock.calls.map(([x, y]) => [x, y])).toEqual(anchors(c, -1).map(({ x, y }) => [x, y]))
  })
})

describe('Living Ornament', () => {
  it.each([0, 1, 2])('retains pillar %i at every size and nests its own contour', (index) => {
    const paths: number[][][] = []
    const ctx = {
      moveTo: (x: number, y: number) => paths.push([[x, y]]),
      lineTo: (x: number, y: number) => paths[paths.length - 1].push([x, y]),
      closePath: () => {},
    } as unknown as CanvasRenderingContext2D
    for (const [pixels, count] of [[4, 1], [10, 2], [30, 2 + [3, 4, 6][index]]]) {
      paths.length = 0
      blossom(ctx, index, 0, 0, 1, 0, pixels)
      expect(paths).toHaveLength(count)
      const expected = pillarPath(index, 1)
      paths[0].forEach(([x, y], i) => {
        expect(x).toBeCloseTo(expected[i][0])
        expect(y).toBeCloseTo(expected[i][1])
      })
      for (const path of paths) expect(path).toHaveLength(expected.length)
    }
  })

  it('frames occupied ISO planes without extra anchors, captions or changes to the layout', () => {
    const canvas = document.createElement('canvas')
    const stroke = vi.fn(), arc = vi.fn(), fillText = vi.fn(), save = vi.fn(), restore = vi.fn()
    const ctx = new Proxy(
      { canvas, stroke, arc, fillText, save, restore },
      { get: (t, k) => Reflect.get(t, k) ?? (() => {}) },
    ) as unknown as CanvasRenderingContext2D
    const before = example.map(n => ({ ...n }))
    tapestry(ctx, example, initial, 850, 610, 1, -1, -1, 1)
    expect(stroke).toHaveBeenCalledTimes(9)
    expect(arc).not.toHaveBeenCalled()
    expect(fillText).not.toHaveBeenCalled()
    expect(restore.mock.calls).toHaveLength(save.mock.calls.length)
    expect(example).toEqual(before)
    stroke.mockClear()
    tapestry(ctx, example.slice(0, 1), initial, 850, 610, 1, 2, -1, 1)
    expect(stroke).not.toHaveBeenCalled()
  })
})
