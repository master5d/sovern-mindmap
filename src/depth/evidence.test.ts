import { describe, expect, it } from 'vitest'
import type { Item, Link } from '../lab/geometry'
import { evidencePath } from './evidence'

const project = (label: string): Item => ({
  id: 'project:' + label.toLowerCase(),
  layer: 2,
  label,
  group: 'product',
  source: 'layout',
  x: 0,
  y: 0,
  z: 0,
})
const harbor = project('Harbor')
const edge: Link = {
  from: harbor.id,
  to: 'project:canvas',
  kind: 'build-copy',
  source: 'Harbor/lib/example.py:116',
}

describe('snapshot evidence paths', () => {
  it('maps a source to the consumer virtual root, including in Impact', () => {
    expect(evidencePath(harbor, edge)).toEqual({ path: 'repo/lib/example.py', line: 116 })
    expect(evidencePath(project('Canvas'), edge)).toHaveProperty('reason')
  })
  it.each([
    ['Atlas', 'core', 'a.py'],
    ['Canvas', 'src', 'a.ts'],
  ])('preserves %s pilot paths and rejects siblings', (name, root, file) => {
    const consumer = project(name)
    const map = (dir: string) =>
      evidencePath(consumer, {
        ...edge,
        from: consumer.id,
        to: harbor.id,
        source: name + '/' + dir + '/' + file + ':3',
      })
    expect(map(root)).toEqual({ path: root + '/' + file, line: 3 })
    expect(map(root + '-other')).toHaveProperty('reason')
    expect(map('scripts')).toHaveProperty('reason')
  })
  it('rejects unsupported consumers and non-project edges', () => {
    expect(evidencePath({ ...harbor, group: 'personal' }, edge)).toHaveProperty('reason')
    expect(evidencePath(harbor, { ...edge, to: 'machine:server' })).toHaveProperty('reason')
    expect(evidencePath(harbor, { ...edge, kind: 'mention' })).toHaveProperty('reason')
  })
  it.each([
    'Mobius /links/0',
    'OTHER/a.py:1',
    'Harbor/C:/a.py:1',
    'Harbor//a.py:1',
    'Harbor/foo/../a.py:1',
    'Harbor/foo\\a.py:1',
    'Harbor/a.py:0',
    'Harbor/a.py:-1',
    'Harbor/a.py:1.5',
    'Harbor/a.py:9007199254740992',
    'Harbor/a.py',
  ])('rejects a malformed or unrelated source %s', (source) => {
    expect(evidencePath(harbor, { ...edge, source })).toHaveProperty('reason')
  })
})
