
import type { BlockDoc, Finding, Layout, RelationDoc, TunnelDoc } from './types'

const DEFAULT_CONDITION: Record<string, string> = {
  delay: 'delay_done',
  filter: 'filter_yes',
  ask: 'ask_answered',
  wait_event: 'event_ok',
  deliver: 'deliver_ok',
  split: 'split_branch',
}

/**
 * Граница загрузки: `Tunnel.to_dict()` ядра опускает пустые ключи, у свежего туннеля нет `blocks` и
 * `relations`. Холст разыменовывает их безусловно, поэтому здесь они достраиваются. Остальное
 * (name, entry, неизвестные ключи) не трогается; документ без пропусков возвращается тем же объектом.
 */
export function normalizeDoc(raw: Partial<TunnelDoc> | null | undefined): TunnelDoc {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<TunnelDoc>
  const blocksOk = d.blocks != null && typeof d.blocks === 'object' && !Array.isArray(d.blocks)
  if (blocksOk && Array.isArray(d.relations)) return d as TunnelDoc
  return {
    ...d,
    blocks: blocksOk ? d.blocks! : {},
    relations: Array.isArray(d.relations) ? d.relations : [],
  } as TunnelDoc
}

/** Габариты карточки блока на холсте (ширина — 240 px в tunnel.css, высота зависит от текста и кнопок). */
export const NODE_W = 240
export const NODE_H = 120
export const NODE_GAP = 24
const FREE_SPOT_ROWS = 40
const FREE_SPOT_COLS = 6

/** Запасная позиция блока без записи в layout: сетка в 4 колонки по порядку блоков в документе. */
export function fallbackPosition(index: number): [number, number] {
  return [(index % 4) * 300, Math.floor(index / 4) * 200]
}

/** Позиции, которые холст реально рисует: layout[id] или запасная по порядку блоков (один источник с derivedNodes). */
export function effectiveLayout(doc: TunnelDoc, layout: Layout): Layout {
  const out: Layout = {}
  Object.keys(doc.blocks).forEach((id, i) => { out[id] = layout[id] ?? fallbackPosition(i) })
  return out
}

/** Видимая область холста в координатах потока. */
export interface Area { x: number; y: number; w: number; h: number }

/** Карточка с левым верхним углом `at` целиком лежит в области. */
export function inView(at: [number, number], v: Area): boolean {
  return at[0] >= v.x && at[1] >= v.y && at[0] + NODE_W <= v.x + v.w && at[1] + NODE_H <= v.y + v.h
}

/**
 * Ближайшее свободное место для новой карточки. С `view` (область достаточного размера) сначала перебирается
 * сетка внутри неё от точки `want` (прижатой в область), ближайшая свободная выигрывает; если места внутри нет
 * (или области нет) — поиск от `want` вниз (с прыжком через занятую рамку), затем вправо на следующую колонку;
 * число шагов ограничено, иначе — под самым нижним блоком. Вызывающий проверяет `inView` и двигает вид.
 * `sizes` — измеренные габариты уже стоящих блоков (если холст их знает), иначе NODE_W × NODE_H.
 */
export function freeSpot(
  layout: Layout, want: [number, number], sizes: Record<string, { w: number; h: number }> = {},
  view?: Area,
): [number, number] {
  const rects = Object.entries(layout).map(([id, p]) => ({
    x: p[0], y: p[1], w: sizes[id]?.w ?? NODE_W, h: sizes[id]?.h ?? NODE_H,
  }))
  const hit = (x: number, y: number) => rects.find(r =>
    x < r.x + r.w && r.x < x + NODE_W && y < r.y + r.h && r.y < y + NODE_H)
  if (view && view.w >= NODE_W && view.h >= NODE_H) {
    const maxX = view.x + view.w - NODE_W
    const maxY = view.y + view.h - NODE_H
    const wx = Math.min(Math.max(want[0], view.x), maxX)
    const wy = Math.min(Math.max(want[1], view.y), maxY)
    if (!hit(wx, wy)) return [wx, wy]
    const axis = (from: number, to: number) => {
      const v: number[] = []
      for (let c = from; c < to; c += NODE_GAP) v.push(c)
      v.push(to)
      return v
    }
    const cands: Array<[number, number, number]> = []
    for (const y of axis(view.y, maxY)) for (const x of axis(view.x, maxX)) {
      cands.push([x, y, (x - wx) ** 2 + (y - wy) ** 2])
    }
    cands.sort((a, b) => a[2] - b[2])
    for (const [x, y] of cands) if (!hit(x, y)) return [x, y]
  }
  for (let col = 0; col < FREE_SPOT_COLS; col++) {
    const x = want[0] + col * (NODE_W + NODE_GAP)
    let y = want[1]
    for (let row = 0; row < FREE_SPOT_ROWS; row++) {
      const r = hit(x, y)
      if (!r) return [x, y]
      y = r.y + r.h + NODE_GAP
    }
  }
  const bottom = rects.reduce((m, r) => Math.max(m, r.y + r.h), want[1])
  return [want[0], bottom + NODE_GAP]
}

export function addBlock(
  doc: TunnelDoc, type: string, at: [number, number], layout: Layout,
): { doc: TunnelDoc; layout: Layout; id: string } {
  let n = 1
  while (`${type}-${n}` in doc.blocks) n += 1
  const id = `${type}-${n}`
  const block: BlockDoc = {
    id, type, content: {}, buttons: [], params: {}, note: null,
    addresses: [], protect_content: false, stage: null, entry: false,
  }
  return {
    doc: { ...doc, blocks: { ...doc.blocks, [id]: block } },
    layout: { ...layout, [id]: [at[0], at[1]] },
    id,
  }
}

export function connect(doc: TunnelDoc, from: string, to: string, fromButton?: string): TunnelDoc {
  const src = doc.blocks[from]
  if (!src || !doc.blocks[to]) return doc
  let condition: string
  if (fromButton) {
    condition = 'button'
  } else if (src.type === 'filter') {
    const hasYes = doc.relations.some(r => r.from_block === from && r.condition === 'filter_yes')
    condition = hasYes ? 'filter_no' : 'filter_yes'
  } else {
    condition = DEFAULT_CONDITION[src.type] ?? 'pass'
  }
  const dup = doc.relations.some(r =>
    r.from_block === from && r.to_block === to && r.condition === condition
    && (r.from_button ?? undefined) === (fromButton || undefined))
  if (dup) return doc
  const rel: RelationDoc = fromButton
    ? { from_block: from, from_button: fromButton, to_block: to, condition }
    : { from_block: from, to_block: to, condition }
  return { ...doc, relations: [...doc.relations, rel] }
}

export function removeBlocks(
  doc: TunnelDoc, ids: string[], layout: Layout,
): { doc: TunnelDoc; layout: Layout } {
  const gone = new Set(ids)
  const blocks: Record<string, BlockDoc> = {}
  for (const [k, b] of Object.entries(doc.blocks)) if (!gone.has(k)) blocks[k] = b
  const lay: Layout = {}
  for (const [k, p] of Object.entries(layout)) if (!gone.has(k)) lay[k] = p
  const relations = doc.relations.filter(r =>
    !gone.has(r.from_block) && !(r.to_block != null && gone.has(r.to_block)))
  const next: TunnelDoc = { ...doc, blocks, relations }
  if (doc.entry && gone.has(doc.entry)) next.entry = ''
  return { doc: next, layout: lay }
}

export function removeRelations(doc: TunnelDoc, indexes: number[]): TunnelDoc {
  const drop = new Set(indexes)
  return { ...doc, relations: doc.relations.filter((_, i) => !drop.has(i)) }
}

export function updateBlock(doc: TunnelDoc, id: string, patch: Partial<BlockDoc>): TunnelDoc {
  const cur = doc.blocks[id]
  if (!cur) return doc
  return { ...doc, blocks: { ...doc.blocks, [id]: { ...cur, ...patch, id } } }
}

export function setEntry(doc: TunnelDoc, id: string): TunnelDoc {
  return { ...doc, entry: id }
}

export function setRelation(doc: TunnelDoc, index: number, patch: Partial<RelationDoc>): TunnelDoc {
  const cur = doc.relations[index]
  if (!cur) return doc
  const relations = doc.relations.slice()
  relations[index] = { ...cur, ...patch }
  return { ...doc, relations }
}

// Туннельный уровень в выдаче validate.py/lint.py: `entry`, `blocks` и `exit_on[i]`.
// Остальное — id блока (возможно с путём `.buttons...` / `.content...[i]`) или список id через ", ".
const TUNNEL_LEVEL = new Set(['entry', 'blocks'])

export function findingsByTarget(findings: Finding[]): {
  blocks: Record<string, Finding[]>
  relations: Record<number, Finding[]>
  tunnel: Finding[]
} {
  const out = {
    blocks: {} as Record<string, Finding[]>,
    relations: {} as Record<number, Finding[]>,
    tunnel: [] as Finding[],
  }
  for (const f of findings) {
    const w = f.where ?? ''
    const rel = /^relations\[(\d+)\]/.exec(w)
    if (rel) {
      const i = Number(rel[1]);
      (out.relations[i] ??= []).push(f)
    } else if (w === '' || TUNNEL_LEVEL.has(w) || /^exit_on\[/.test(w)) {
      out.tunnel.push(f)
    } else {
      // loop_without_wait: where = "a, b" — одна находка на каждый блок цикла.
      const seen = new Set<string>()
      for (const part of w.split(', ')) {
        const dot = part.indexOf('.')
        const block = dot === -1 ? part : part.slice(0, dot)
        if (seen.has(block)) continue
        seen.add(block);
        (out.blocks[block] ??= []).push(f)
      }
    }
  }
  return out
}
