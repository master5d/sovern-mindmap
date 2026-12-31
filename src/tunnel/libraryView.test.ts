// Начальный вид холста «библиотеки»: полная подгонка, если читаема, иначе читаемый масштаб в самом людном окне.
import { describe, it, expect } from 'vitest'
import {
  LIBRARY_MIN_ZOOM, LIBRARY_START_ZOOM, densestWindowNode, initialLibraryViewport, nodesBounds, type ViewNode,
} from './libraryView'

const canvas = { width: 1200, height: 800 }
// Окно холста при масштабе 0.6 в координатах графа: 2000 × 1333.
const WINDOW = { w: 1200 / 0.6, h: 800 / 0.6 }
const n = (id: string, x: number, y: number, extra: Partial<ViewNode> = {}): ViewNode => ({ id, x, y, ...extra })
// Центр блока по умолчанию (240 × 120) — для ожидаемого вьюпорта.
const centred = (x: number, y: number, w = 240, h = 120) => ({
  zoom: LIBRARY_START_ZOOM, x: 600 - (x + w / 2) * 0.6, y: 400 - (y + h / 2) * 0.6,
})

describe('nodesBounds', () => {
  it('covers positions plus node size, falling back to the default size for unmeasured nodes', () => {
    const b = nodesBounds([n('a', 0, 0), n('b', 1000, 500, { width: 100, height: 50 })])
    expect(b).toEqual({ x: 0, y: 0, width: 1100, height: 550 })
  })

  it('returns null for an empty graph', () => {
    expect(nodesBounds([])).toBeNull()
  })
})

describe('densestWindowNode', () => {
  it('is null for an empty graph and the node itself for a single node', () => {
    expect(densestWindowNode([], canvas, 0.6)).toBeNull()
    expect(densestWindowNode([n('only', 50, 50)], canvas, 0.6)?.id).toBe('only')
  })

  it('counts blocks whose centre lies in the window (canvas / zoom) centred on the candidate, edge included', () => {
    // f — самый верхний, поэтому выигрывает только при ничьей 1:1:1. Центры a и b различаются по x на dx.
    const withGap = (dx: number) => densestWindowNode([n('a', 0, 0), n('b', dx, 0), n('f', 5000, -5000)], canvas, 0.6)?.id
    expect(withGap(WINDOW.w / 2)).toBe('a') // ровно на краю окна — внутри: у a и b счёт 2
    expect(withGap(WINDOW.w / 2 + 1)).toBe('f') // на 1 px дальше — снаружи: у всех счёт 1, выигрывает верхний
  })

  it('an outlier entry loses to the densest cluster', () => {
    const nodes = [
      n('entry', 0, 0, { isEntry: true }),
      n('c1', 20000, 10000), n('c2', 20400, 10100), n('c3', 20800, 10200), n('c4', 21200, 10300),
    ]
    // c2 и c3 видят всех четверых; c1 не видит c4 (1200 > 1000) — ничья c2/c3, выигрывает верхний.
    expect(densestWindowNode(nodes, canvas, 0.6)?.id).toBe('c2')
  })

  it('the entry wins when its own window is as dense as the best one', () => {
    const nodes = [
      n('a', 400, 100), n('entry', 0, 0, { isEntry: true }), n('b', 800, 200), n('far', 20000, 10000),
    ]
    expect(densestWindowNode(nodes, canvas, 0.6)?.id).toBe('entry')
  })

  it('ties without the entry go to the top-most, then the left-most block', () => {
    expect(densestWindowNode([n('r', 5000, 0), n('l', 0, 200)], canvas, 0.6)?.id).toBe('r')
    expect(densestWindowNode([n('r', 5000, 100), n('l', 0, 100), n('x', 9000, 100)], canvas, 0.6)?.id).toBe('l')
  })

  it('an entry with a lower count than the best window does not win the tie-break', () => {
    const nodes = [n('entry', 0, 0, { isEntry: true }), n('p', 9000, 0), n('q', 9500, 0)]
    expect(densestWindowNode(nodes, canvas, 0.6)?.id).toBe('p')
  })
})

describe('initialLibraryViewport', () => {
  it('a small graph that fits readably gets a full fit', () => {
    const v = initialLibraryViewport([n('a', 0, 0, { isEntry: true }), n('b', 760, 380)], canvas)
    expect(v).toEqual({ mode: 'fit' })
  })

  // xyflow: числовой padding p даёт поле floor((V - V/(1+p)) / 2) с каждой стороны. При p = 0.2 и холсте 1200 px
  // это 100 px, и масштаб подгонки по ширине = 1000 / ширина графа: граница 0.5 — граф шириной 2000 px.
  it('straddles the real 0.5 boundary on a 1200 px canvas (a graph about 2000 px wide)', () => {
    // Рамка: x от 0 до x2 + 240; ширина графа = x2 + 240.
    const at = (width: number) => initialLibraryViewport(
      [n('a', 0, 0, { isEntry: true }), n('b', width - 240, 0)], canvas,
    )
    expect(at(1990)).toEqual({ mode: 'fit' }) // fit zoom ≈ 0.5025
    const below = at(2010) // fit zoom ≈ 0.4975
    expect('mode' in below).toBe(false)
    expect(below).toMatchObject({ zoom: LIBRARY_START_ZOOM })
  })

  it('a huge spread graph of isolated blocks keeps the entry block centred at zoom 0.6', () => {
    const v = initialLibraryViewport(
      [n('a', -2000, -1000), n('entry', 4000, 1500, { isEntry: true }), n('c', 28000, 19000)], canvas,
    )
    expect(v).toEqual(centred(4000, 1500))
  })

  it('an outlier entry: the view centres on the best block of the dense cluster elsewhere', () => {
    const v = initialLibraryViewport([
      n('entry', 0, 0, { isEntry: true }),
      n('c1', 20000, 10000), n('c2', 20400, 10100), n('c3', 20800, 10200), n('c4', 21200, 10300),
    ], canvas)
    expect(v).toEqual(centred(20400, 10100))
    if ('mode' in v) throw new Error('expected a viewport')
    expect((20400 + 120) * v.zoom + v.x).toBeCloseTo(600, 9)
    expect((10100 + 60) * v.zoom + v.y).toBeCloseTo(400, 9)
  })

  it('centres by the measured size of the chosen block when it is known', () => {
    const v = initialLibraryViewport(
      [n('entry', 4000, 1500, { isEntry: true, width: 240, height: 66 }), n('far', 30000, 20000)], canvas,
    )
    expect(v).toEqual(centred(4000, 1500, 240, 66))
  })

  it('a single block is fitted as a whole; an empty graph and an unmeasurable canvas fall back to fit', () => {
    expect(initialLibraryViewport([n('only', 0, 0, { isEntry: true })], canvas)).toEqual({ mode: 'fit' })
    expect(initialLibraryViewport([], canvas)).toEqual({ mode: 'fit' })
    expect(initialLibraryViewport([n('a', 0, 0), n('b', 30000, 20000)], { width: 0, height: 0 })).toEqual({ mode: 'fit' })
  })

  it('the library min zoom lets the fit button show a huge graph', () => {
    expect(LIBRARY_MIN_ZOOM).toBeLessThanOrEqual(0.05)
  })
})
