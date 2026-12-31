import { describe, it, expect } from 'vitest'
import {
  reconcileRelationSelection, resolveFlowSelection, shortcutKey,
} from './selection'
import type { RelationDoc } from './types'

const rel = (f: string, t: string, condition = 'pass'): RelationDoc => ({ from_block: f, to_block: t, condition })

describe('reconcileRelationSelection', () => {
  const prev = [rel('a', 'b'), rel('b', 'c'), rel('a', 'c')]

  it('keeps non-relation selection untouched', () => {
    expect(reconcileRelationSelection(prev, [], null)).toBeNull()
    const blk = { kind: 'block' as const, id: 'a' }
    expect(reconcileRelationSelection(prev, [], blk)).toBe(blk)
  })

  it('follows the relation to its new index', () => {
    const next = [prev[1], prev[2]]
    expect(reconcileRelationSelection(prev, next, { kind: 'relation', id: '1' })).toEqual({ kind: 'relation', id: '0' })
  })

  it('clears when the selected relation is gone, even if a neighbour took its index', () => {
    const next = [prev[0], prev[2]]
    expect(reconcileRelationSelection(prev, next, { kind: 'relation', id: '1' })).toBeNull()
  })

  it('keeps the index after an in-place edit of the selected relation', () => {
    const next = [prev[0], rel('b', 'c', 'timeout'), prev[2]]
    expect(reconcileRelationSelection(prev, next, { kind: 'relation', id: '1' })).toEqual({ kind: 'relation', id: '1' })
  })

  it('clears for an unknown index', () => {
    expect(reconcileRelationSelection(prev, prev, { kind: 'relation', id: '9' })).toBeNull()
  })
})

describe('resolveFlowSelection', () => {
  it('keeps a multi-selection the store cannot express', () => {
    const r = resolveFlowSelection(null, ['a', 'b'], [])
    expect([...r.nodes]).toEqual(['a', 'b'])
  })

  it('keeps flow selection that already matches the store', () => {
    const r = resolveFlowSelection({ kind: 'block', id: 'a' }, ['a'], [])
    expect([...r.nodes]).toEqual(['a'])
  })

  it('store selection wins over a stale flow selection', () => {
    const r = resolveFlowSelection({ kind: 'block', id: 'new' }, ['old'], [])
    expect([...r.nodes]).toEqual(['new'])
    expect(r.edges.size).toBe(0)
  })

  it('relation selection maps to the edge id', () => {
    const r = resolveFlowSelection({ kind: 'relation', id: '2' }, ['x'], [])
    expect([...r.edges]).toEqual(['r2'])
    expect(r.nodes.size).toBe(0)
  })
})

describe('shortcutKey', () => {
  const ev = (key: string, code: string) => ({ key, code }) as KeyboardEvent
  it('uses the latin key when present', () => {
    expect(shortcutKey(ev('Z', 'KeyZ'))).toBe('z')
    expect(shortcutKey(ev('z', 'KeyW'))).toBe('z')
  })
  it('falls back to the physical key on a non-latin layout', () => {
    expect(shortcutKey(ev('я', 'KeyZ'))).toBe('z')
    expect(shortcutKey(ev('ы', 'KeyS'))).toBe('s')
    expect(shortcutKey(ev('н', 'KeyY'))).toBe('y')
  })
  it('returns the lowercased key when there is no letter code', () => {
    expect(shortcutKey(ev('Enter', 'Enter'))).toBe('enter')
    expect(shortcutKey(ev('я', ''))).toBe('я')
  })
})
