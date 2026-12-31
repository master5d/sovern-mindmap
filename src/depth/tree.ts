import { initialLens, neighbourhood, type Lens, type FileGraph } from './python'
import type { Item, Link } from '../lab/geometry'

export interface SourceTree {
  root: string
  files: string[]
  imports: { from: string; to: string; line: number; kind: string }[]
}
export interface Tree {
  project: Item
  root: string
  children: Map<string, string[]>
  links: Map<string, Link[]>
  files: Set<string>
  paths: string[]
}
export interface Branch {
  tree: Tree
  dir: string
  anchor: Item
  python?: FileGraph
  lens?: Lens
  evidence?: { line: number; path: string; relation: string }
}

export function codeRoot(project: Item) {
  if (project.id === 'project:canvas') return 'src'
  if (project.id === 'project:atlas') return 'core'
  const key = project.id.slice('project:'.length)
  if (
    project.layer !== 2 ||
    !project.id.startsWith('project:') ||
    !/^[a-z0-9][a-z0-9._-]{0,99}$/.test(key) ||
    key.includes('..') ||
    !['core', 'product', 'spike', 'showcase'].includes(project.group) ||
    / · (bare|без Git)$/.test(project.label)
  )
    return null
  return 'repo'
}
export function dirname(path: string) {
  return path.slice(0, path.lastIndexOf('/'))
}
export function basename(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function indexTree(project: Item, data: SourceTree): Tree {
  const root = codeRoot(project)
  if (!root || data.root !== root || !data.files.length) throw new Error('Missing source tree')
  const children = new Map<string, string[]>([[root, []]])
  const files = new Set(data.files)
  for (const file of files) {
    if (
      !file.startsWith(root + '/') ||
      file.split('/').some((part) => !part || part === '..' || part === '.')
    )
      throw new Error('Invalid source path')
    let path = file
    while (path !== root) {
      const parent = dirname(path)
      const entries = children.get(parent)
      if (entries) {
        entries.push(path)
        break
      }
      children.set(parent, [path])
      path = parent
    }
  }
  for (const entries of children.values()) {
    entries.sort((a, b) => Number(children.has(b)) - Number(children.has(a)) || a.localeCompare(b, 'en'))
  }
  const links = new Map<string, Link[]>()
  for (const { from, to, line, kind } of data.imports) {
    if (!files.has(from) || !files.has(to) || from === to) continue
    const edge = { from, to, kind, source: from + ':' + line }
    for (const path of [from, to]) {
      const list = links.get(path) ?? []
      list.push(edge)
      links.set(path, list)
    }
  }
  return {
    root,
    project,
    files,
    links,
    children,
    paths: [...children.keys(), ...files].filter((p) => p !== root),
  }
}

export async function fetchTree(project: Item) {
  const root=codeRoot(project)
  if(!root)throw new Error('Unsupported demo project')
  const files=root==='core'?['core/main.py','core/utils.py']:[root+'/main.ts',root+'/lib/utils.ts']
  return indexTree(project,{root,files,imports:[{from:files[0],to:files[1],line:1,kind:'static'}]})
}

export function category(tree: Tree, path: string) {
  if (tree.children.has(path)) return 'каталог'
  if (/\.(css|scss)$/.test(path)) return 'стили'
  if (/(\.test\.|\/test_|\/tests\/|\.spec\.)/.test(path)) return 'тест'
  return 'файл'
}

// Each ring adds eight more places than the preceding ring. An empty central
// cell retains the parent glyph, even when the camera is directly overhead.
function ring(i: number) {
  const radius = Math.ceil((Math.sqrt(i + 2) - 1) / 2)
  const index = i - ((2 * radius - 1) ** 2 - 1)
  const edge = 2 * radius
  const u = (index % edge) - radius
  return [
    [u, -radius],
    [radius, u],
    [-u, radius],
    [-radius, -u],
  ][Math.floor(index / edge)]
}

export function expand(branch: Branch, selection: string) {
  const { tree, dir, anchor } = branch
  if (branch.python && selection)
    return neighbourhood(anchor, selection, branch.python, branch.lens ?? initialLens)
  const children = tree.children.get(dir) ?? []
  const edges = tree.links.get(selection) ?? []
  const paths = new Set(children)
  for (const e of edges) {
    paths.add(e.from)
    paths.add(e.to)
  }
  const items: Item[] = [
    {
      ...anchor,
      id: dir,
      folderMark: tree.project.carpet && dir !== tree.root ? tree.project.id : undefined,
      glyph: dir === tree.root ? tree.project.id : dir,
      label: basename(dir),
      group: dir,
      source: dir,
      layer: 2,
    },
  ]
  const outer = Math.ceil((Math.sqrt(children.length + 1) - 1) / 2) + 2
  const rows = 2 * outer - 1
  const count = paths.size - children.length
  let outside = 0
  let index = 0
  for (const path of paths) {
    const type = category(tree, path)
    const external = dirname(path) !== dir
    // External imports occupy columns beyond the membership brackets, in both views.
    const [u, v] = external
      ? [outer + Math.floor(outside / rows), (outside % rows) - (Math.min(count, rows) - 1) / 2]
      : ring(index++)
    if (external) outside++
    items.push({
      ...anchor,
      id: path,
      folderMark: tree.project.carpet && type === 'каталог' ? tree.project.id : undefined,
      glyph: path,
      external,
      label: external ? '↗ ' + path : basename(path),
      group: dir,
      source: path,
      parent: dirname(path),
      layer: type === 'каталог' ? 2 : type === 'тест' ? 0 : 1,
      x: anchor.x + u * 76,
      y: anchor.y + v * 76,
      z: anchor.z,
    })
  }
  return { items, edges }
}
