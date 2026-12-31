
import { getViewportForBounds } from '@xyflow/react'
import { NODE_H, NODE_W } from './model'

/** Минимальный масштаб, при котором полная подгонка ещё считается читаемой. */
export const LIBRARY_READABLE_ZOOM = 0.5
/** Масштаб старта, когда полная подгонка нечитаема. */
export const LIBRARY_START_ZOOM = 0.6
/** Нижняя граница масштаба в режиме «библиотека»: кнопка «вписать» должна показать весь большой шаблон. */
export const LIBRARY_MIN_ZOOM = 0.05
/** Подгонка — те же поля и потолок масштаба, что у начальной подгонки обычного редактора. */
export const LIBRARY_FIT = { maxZoom: 1, padding: 0.2 }

export interface ViewNode {
  id: string
  x: number
  y: number
  /** Измеренные размеры; пока узел не измерен — размеры по умолчанию. */
  width?: number
  height?: number
  isEntry?: boolean
}
export interface Bounds { x: number; y: number; width: number; height: number }
export interface CanvasSize { width: number; height: number }
export type LibraryViewport = { mode: 'fit' } | { x: number; y: number; zoom: number }

/** Рамка всех узлов в координатах потока; null для пустого графа. */
export function nodesBounds(nodes: ViewNode[]): Bounds | null {
  if (nodes.length === 0) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const n of nodes) {
    x0 = Math.min(x0, n.x)
    y0 = Math.min(y0, n.y)
    x1 = Math.max(x1, n.x + (n.width ?? NODE_W))
    y1 = Math.max(y1, n.y + (n.height ?? NODE_H))
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** Размер узла для расчётов: измеренный, иначе по умолчанию. */
const sizeOf = (n: ViewNode) => ({ w: n.width ?? NODE_W, h: n.height ?? NODE_H })

// При движении слева направо площадь растёт с постоянной скоростью между краями блоков.
class AreaSum {
  private x = 0
  private area = 0
  private rate = 0
  private active = 0

  at(x: number) {
    return this.area + (x - this.x) * this.rate
  }

  change(x: number, delta: number) {
    this.area = this.at(x)
    this.x = x
    this.active += delta > 0 ? 1 : -1
    // Остаток округления не должен накапливаться на пустом промежутке между кластерами.
    this.rate = this.active ? this.rate + delta : 0
  }
}

/** Дерево по границам блоков на Y. В каждом отрезке храним отдельно равномерное покрытие
 * на единицу высоты и суммарную площадь тех блоков, которые покрывают лишь часть отрезка. */
class AreaStrip {
  private readonly top: number
  private readonly bottom: number
  private readonly children: AreaStrip[] = []
  private readonly uniform = new AreaSum()
  private readonly partial = new AreaSum()

  constructor(ys: number[], lo = 0, hi = ys.length - 1) {
    this.top = ys[lo]
    this.bottom = ys[hi]
    if (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2)
      this.children = [new AreaStrip(ys, lo, mid), new AreaStrip(ys, mid, hi)]
    }
  }

  change(x: number, top: number, bottom: number, density: number) {
    if (bottom <= this.top || top >= this.bottom) return
    if (top <= this.top && bottom >= this.bottom) {
      this.uniform.change(x, density)
      return
    }
    const height = Math.min(bottom, this.bottom) - Math.max(top, this.top)
    this.partial.change(x, density * height)
    for (const child of this.children) child.change(x, top, bottom, density)
  }

  areaTo(x: number, top: number, bottom: number): number {
    if (bottom <= this.top || top >= this.bottom) return 0
    const height = Math.min(bottom, this.bottom) - Math.max(top, this.top)
    let area = this.uniform.at(x) * height
    if (top <= this.top && bottom >= this.bottom) return area + this.partial.at(x)
    for (const child of this.children) area += child.areaTo(x, top, bottom)
    return area
  }
}

type SweepEvent = { x: number; top: number; bottom: number } & (
  { density: number } | { candidate: number; sign: number }
)

/** Вклад блока — доля его площади в окне. Счёт окна равен разности накопленных площадей
 * у правого и левого края. После сортировки каждое событие обходит только граничные пути
 * дерева и их соседей, даже для совпадающих блоков. Итого O(n log n) времени и O(n) памяти. */
export function densestWindowNode(nodes: ViewNode[], canvas: CanvasSize, zoom: number): ViewNode | null {
  if (nodes.length === 0) return null
  const halfW = canvas.width / zoom / 2
  const halfH = canvas.height / zoom / 2
  const events: SweepEvent[] = []
  const ys = new Set<number>()
  nodes.forEach((n, candidate) => {
    const { w, h } = sizeOf(n)
    if (w > 0 && h > 0) {
      ys.add(n.y).add(n.y + h)
      const density = 1 / (w * h)
      events.push({ x: n.x, top: n.y, bottom: n.y + h, density })
      events.push({ x: n.x + w, top: n.y, bottom: n.y + h, density: -density })
    }
    const cx = n.x + w / 2, cy = n.y + h / 2
    const top = cy - halfH, bottom = cy + halfH
    events.push({ x: cx - halfW, top, bottom, candidate, sign: -1 })
    events.push({ x: cx + halfW, top, bottom, candidate, sign: 1 })
  })
  const scores = new Float64Array(nodes.length)
  if (ys.size > 1) {
    const strip = new AreaStrip([...ys].sort((a, b) => a - b))
    for (const event of events.sort((a, b) => a.x - b.x)) {
      const { x, top, bottom } = event
      if ('density' in event) strip.change(x, top, bottom, event.density)
      else scores[event.candidate] += event.sign * strip.areaTo(x, top, bottom)
    }
  }
  // Допуск отсчитываем от общего максимума, иначе цепочка почти равных сумм зависит от порядка.
  const max = scores.reduce((a, b) => Math.max(a, b))
  let best: ViewNode | null = null
  nodes.forEach((n, i) => {
    if (max - scores[i] <= 1e-9 && (!best || wins(n, best))) best = n
  })
  return best
}

/** Ничья по счёту: вход побеждает; иначе выше, затем левее. */
function wins(cand: ViewNode, cur: ViewNode): boolean {
  if (Boolean(cand.isEntry) !== Boolean(cur.isEntry)) return cand.isEntry === true
  return cand.y < cur.y || (cand.y === cur.y && cand.x < cur.x)
}

/**
 * Решение о начальном виде: `{mode:'fit'}` — вписать весь граф; иначе готовый вьюпорт при масштабе 0.6 с центром
 * самого людного окна (см. densestWindowNode) в центре холста. Без блоков или с неизмеримым холстом — полная подгонка.
 */
export function initialLibraryViewport(nodes: ViewNode[], canvas: CanvasSize): LibraryViewport {
  const bounds = nodesBounds(nodes)
  if (!bounds || !(canvas.width > 0) || !(canvas.height > 0) || !(bounds.width > 0) || !(bounds.height > 0)) {
    return { mode: 'fit' }
  }
  const full = getViewportForBounds(
    bounds, canvas.width, canvas.height, LIBRARY_MIN_ZOOM, LIBRARY_FIT.maxZoom, LIBRARY_FIT.padding,
  )
  if (full.zoom >= LIBRARY_READABLE_ZOOM) return { mode: 'fit' }
  const anchor = densestWindowNode(nodes, canvas, LIBRARY_START_ZOOM)
  if (!anchor) return { mode: 'fit' }
  const { w, h } = sizeOf(anchor)
  return {
    zoom: LIBRARY_START_ZOOM,
    x: canvas.width / 2 - (anchor.x + w / 2) * LIBRARY_START_ZOOM,
    y: canvas.height / 2 - (anchor.y + h / 2) * LIBRARY_START_ZOOM,
  }
}
