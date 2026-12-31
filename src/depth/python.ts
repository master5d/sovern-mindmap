import type { Item, Link } from '../lab/geometry'
import type { SourceTree, Tree } from './tree'

export interface PythonIndex {
  version: string
  files: string[]
  imports: SourceTree['imports']
  total: number
  parsed: number
  unresolved: number
}
export type Side = 'out' | 'in'
export type Filter = Side | 'both'
export interface Route extends Link {
  evidence: { line: number; kind: string }[]
}
export interface FileGraph extends Omit<PythonIndex, 'imports' | 'files'> {
  out: Route[]
  in: Route[]
  missing: number
}
export interface Lens {
  filter: Filter
  out: number
  in: number
}
export const initialLens: Lens = { filter: 'both', out: 0, in: 0 }
export const pageSize = 6
export const sideNames = { out: 'Импортирует', in: 'Импортируют его' }

export async function loadPython(): Promise<PythonIndex> {
  return {version:'demo', files:['core/main.py','core/utils.py'], total:2,parsed:2,unresolved:0,
    imports:[{from:'core/main.py',to:'core/utils.py',line:1,kind:'import'}]}
}

export function errorMessage(error: unknown) {
  if (error === 'removed') return 'Файла уже нет в индексе Git. Открой core заново.'
  if (error === 'timeout' || (error instanceof Error && error.name === 'TimeoutError'))
    return 'Истекло время разбора Python.'
  if (error === 'python') return 'Интерпретатор Python недоступен.'
  if (error === 'git') return 'Git недоступен.'
  return 'Не удалось прочитать индекс Python.'
}

// Retain only evidence for the current file in history, never the full index.
export function fileGraph(data: PythonIndex, tree: Tree, path: string): FileGraph {
  const { imports, files, ...status } = data
  if (!files.includes(path)) throw 'removed'
  const groups = { out: new Map<string, Route>(), in: new Map<string, Route>() }
  let missing = 0
  for (const { from, to, line, kind } of imports) {
    if (from === to || (from !== path && to !== path)) continue
    const outgoing = from === path
    const other = outgoing ? to : from
    if (!tree.files.has(other)) {
      missing++
      continue
    }
    const group = outgoing ? groups.out : groups.in
    const route: Route = group.get(other) ?? { from, to, source: from, kind: 'python', evidence: [] }
    if (!route.evidence.some((it) => it.line === line && it.kind === kind))
      route.evidence.push({ line, kind })
    group.set(other, route)
  }
  const sorted = (group: Map<string, Route>) =>
    [...group].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([, v]) => v)
  return { ...status, missing, out: sorted(groups.out), in: sorted(groups.in) }
}

export function page(graph: FileGraph, lens: Lens, side: Side) {
  const total = graph[side].length
  const index = Math.min(lens[side], Math.max(0, Math.ceil(total / pageSize) - 1))
  const start = index * pageSize
  return { index, total, start, routes: graph[side].slice(start, start + pageSize) }
}

// Arrange consumers and providers on opposite sides of the selected file.
// Keep cyclic pairs at a single site. Their two directed edges share the endpoints.
export function neighbourhood(anchor: Item, file: string, graph: FileGraph, lens: Lens) {
  const items: Item[] = []
  const edges: Route[] = []
  const seen = new Set<string>()
  function add(path: string, x: number, y: number) {
    if (seen.has(path)) return
    seen.add(path)
    const label = path.split('/').pop()!
    items.push({
      ...anchor,
      id: path,
      glyph: path,
      group: 'python',
      source: path,
      label,
      x: anchor.x + x,
      y: anchor.y + y,
      layer: path === file ? 2 : label.startsWith('test_') ? 0 : 1,
    })
  }
  add(file, 0, 0)
  for (const side of ['out', 'in'] as const) {
    if (lens.filter !== 'both' && lens.filter !== side) continue
    const { routes } = page(graph, lens, side)
    routes.forEach((route, i) => {
      const other = side === 'out' ? route.to : route.from
      const sign = side === 'out' ? 1 : -1
      add(other, sign * 165, (i - (routes.length - 1) / 2) * 87)
      edges.push(route)
    })
  }
  return { items, edges }
}
