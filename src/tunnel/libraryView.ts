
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

/**
 * Якорь читаемого старта — блок, вокруг которого окно холста (размер canvas / zoom, центр — центр блока) покрывает
 * больше всего центров блоков. Ничья: входной блок, если он среди равных; иначе самый верхний, затем самый левый.
 * (Входной блок — часто одиночка на краю шаблона: его окно почти пустое.)
 */
export function densestWindowNode(nodes: ViewNode[], canvas: CanvasSize, zoom: number): ViewNode | null {
  if (nodes.length === 0) return null
  const halfW = canvas.width / zoom / 2
  const halfH = canvas.height / zoom / 2
  const centres = nodes.map(n => {
    const { w, h } = sizeOf(n)
    return { cx: n.x + w / 2, cy: n.y + h / 2 }
  })
  let best: ViewNode | null = null
  let bestCount = -1
  nodes.forEach((n, i) => {
    let count = 0
    for (const c of centres) {
      if (Math.abs(c.cx - centres[i].cx) <= halfW && Math.abs(c.cy - centres[i].cy) <= halfH) count++
    }
    const better = count > bestCount || (count === bestCount && best !== null && wins(n, best))
    if (better) { best = n; bestCount = count }
  })
  return best
}

/** Ничья по счёту: вход побеждает; иначе выше, затем левее. */
function wins(cand: ViewNode, cur: ViewNode): boolean {
  if (cand.isEntry !== cur.isEntry) return cand.isEntry === true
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
