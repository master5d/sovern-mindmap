import type { Item, Link } from '../lab/geometry'
import { codeRoot } from './tree'

// Only map snapshot metadata. The caller checks the exact path in the consumer's tree.
export function evidencePath(
  project: Item,
  edge: Link,
): { path: string; line: number } | { reason: string } {
  if (project.layer !== 2 || project.id !== edge.from || !edge.to.startsWith('project:'))
    return { reason: 'Источник должен принадлежать проекту-потребителю.' }
  const root = codeRoot(project)
  if (!root) return { reason: 'Для проекта нет доступного дерева кода.' }

  const match = /^([a-z0-9._-]+)\/([^:\\]+):([1-9][0-9]*)$/i.exec(edge.source)
  if (!match || edge.kind === 'mention') return { reason: 'В снимке нет ссылки на файл со строкой.' }
  const [, name, relative, number] = match
  const line = Number(number)
  if (
    'project:' + name.toLowerCase() !== project.id ||
    !Number.isSafeInteger(line) ||
    relative
      .split('/')
      .some((part) => !part || part.startsWith('.') || part.endsWith('.') || part !== part.trim()) ||
    /[<>|"*?\x00-\x1f]/.test(relative)
  )
    return { reason: 'Некорректная ссылка на исходный файл.' }

  if (root === 'repo') return { path: 'repo/' + relative, line }
  if (!relative.startsWith(root + '/')) return { reason: 'Файл за пределами дерева «' + root + '».' }
  return { path: relative, line }
}
