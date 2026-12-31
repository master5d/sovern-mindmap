import { describe, it, expect } from 'vitest'
import {
  addBlock, freeSpot, fallbackPosition, effectiveLayout, inView, NODE_W, NODE_H, NODE_GAP, connect, removeBlocks, removeRelations, updateBlock, setEntry, setRelation, findingsByTarget,
} from './model'
import type { TunnelDoc, Layout, Finding } from './types'

const base = (): TunnelDoc => ({
  id: 't', name: 'T', status: 'draft', version: 1, entry: 'message-1',
  campaign: 'c-1', sources: [{ id: 's', kind: 'deep_link' }],
  blocks: {
    'message-1': {
      id: 'message-1', type: 'message', content: { ru: { telegram: ['hi'] } }, params: { x_unknown: 7 },
      buttons: [{ id: 'b1', kind: 'next', score: { a: 1 }, label: { ru: 'Да' } }],
    },
    'filter-1': { id: 'filter-1', type: 'filter' },
    'delay-1': { id: 'delay-1', type: 'delay' },
  },
  relations: [],
})
const lay = (): Layout => ({ 'message-1': [0, 0], 'filter-1': [10, 10], 'delay-1': [20, 20] })
const frozen = <V>(v: V): V => JSON.parse(JSON.stringify(v)) as V

describe('addBlock', () => {
  it('creates <type>-<n> with the first free n and core defaults, at the given point', () => {
    const r = addBlock(base(), 'message', [5, 6], lay())
    expect(r.id).toBe('message-2')
    expect(r.doc.blocks['message-2']).toEqual({
      id: 'message-2', type: 'message', content: {}, buttons: [], params: {}, note: null,
      addresses: [], protect_content: false, stage: null, entry: false,
    })
    expect(r.layout['message-2']).toEqual([5, 6])
  })
  it('takes the first gap, not max+1', () => {
    const doc = base()
    doc.blocks['ask-2'] = { id: 'ask-2', type: 'ask' }
    const first = addBlock(doc, 'ask', [0, 0], {})
    expect(first.id).toBe('ask-1')
    expect(addBlock(first.doc, 'ask', [0, 0], {}).id).toBe('ask-3')
  })
  it('does not mutate input', () => {
    const doc = base(); const l = lay(); const d0 = frozen(doc); const l0 = frozen(l)
    addBlock(doc, 'ask', [1, 1], l)
    expect(doc).toEqual(d0); expect(l).toEqual(l0)
  })
})

describe('connect', () => {
  it('covers every type in the default-condition table', () => {
    const table: Record<string, string> = {
      delay: 'delay_done', filter: 'filter_yes', ask: 'ask_answered', wait_event: 'event_ok',
      deliver: 'deliver_ok', split: 'split_branch', message: 'pass', action: 'pass', offer: 'pass', menu: 'pass',
    }
    for (const [type, cond] of Object.entries(table)) {
      const doc = base(); doc.blocks['s-1'] = { id: 's-1', type }
      expect(connect(doc, 's-1', 'delay-1').relations).toEqual([
        { from_block: 's-1', to_block: 'delay-1', condition: cond },
      ])
    }
  })
  it('a button gives condition "button" with from_button', () => {
    const d = connect(base(), 'message-1', 'delay-1', 'b1')
    expect(d.relations).toEqual([
      { from_block: 'message-1', from_button: 'b1', to_block: 'delay-1', condition: 'button' },
    ])
  })
  it('filter: first yes, then no', () => {
    let d = connect(base(), 'filter-1', 'delay-1')
    d = connect(d, 'filter-1', 'message-1')
    expect(d.relations.map(r => r.condition)).toEqual(['filter_yes', 'filter_no'])
  })
  it('same pair and condition is a no-op', () => {
    const d = connect(base(), 'message-1', 'delay-1')
    expect(connect(d, 'message-1', 'delay-1')).toEqual(d)
    expect(connect(d, 'message-1', 'delay-1').relations).toHaveLength(1)
    const b = connect(base(), 'message-1', 'delay-1', 'b1')
    expect(connect(b, 'message-1', 'delay-1', 'b1').relations).toHaveLength(1)
  })
  it('missing block returns doc unchanged', () => {
    const doc = base()
    expect(connect(doc, 'nope', 'delay-1')).toBe(doc)
    expect(connect(doc, 'delay-1', 'nope')).toBe(doc)
  })
  it('does not mutate input', () => {
    const doc = base(); const d0 = frozen(doc)
    connect(doc, 'message-1', 'delay-1')
    expect(doc).toEqual(d0)
  })
})

describe('removeBlocks', () => {
  it('removes blocks, their relations (both ends), coordinates; clears entry', () => {
    let doc = connect(base(), 'message-1', 'delay-1')
    doc = connect(doc, 'delay-1', 'filter-1')
    const l = lay()
    const r = removeBlocks(doc, ['message-1'], l)
    expect(Object.keys(r.doc.blocks)).toEqual(['filter-1', 'delay-1'])
    expect(r.doc.relations).toEqual([{ from_block: 'delay-1', to_block: 'filter-1', condition: 'delay_done' }])
    expect(r.layout).toEqual({ 'filter-1': [10, 10], 'delay-1': [20, 20] })
    expect(r.doc.entry).toBe('')
    expect(l['message-1']).toBeDefined()
  })
  it('removing the target drops incoming relations; entry kept when other', () => {
    const doc = connect(base(), 'message-1', 'delay-1')
    const r = removeBlocks(doc, ['delay-1'], lay())
    expect(r.doc.relations).toEqual([])
    expect(r.doc.entry).toBe('message-1')
  })
})

describe('removeRelations', () => {
  it('removes by index and ignores out-of-range', () => {
    let d = connect(base(), 'message-1', 'delay-1')
    d = connect(d, 'delay-1', 'filter-1')
    const r = removeRelations(d, [0, 99, -1])
    expect(r.relations).toEqual([{ from_block: 'delay-1', to_block: 'filter-1', condition: 'delay_done' }])
    expect(d.relations).toHaveLength(2)
  })
})

describe('updateBlock', () => {
  it('patches fields but keeps id', () => {
    const doc = base()
    const d = updateBlock(doc, 'message-1', { id: 'evil', note: 'n', content: { ru: { telegram: ['x'] } } })
    expect(d.blocks['message-1'].id).toBe('message-1')
    expect(d.blocks['message-1'].note).toBe('n')
    expect(d.blocks['message-1'].params).toEqual({ x_unknown: 7 })
    expect(doc.blocks['message-1'].note).toBeUndefined()
  })
  it('unknown block returns doc unchanged', () => {
    const doc = base()
    expect(updateBlock(doc, 'zz', { note: 'x' })).toBe(doc)
  })
})

describe('setEntry', () => {
  it('sets and clears the entry', () => {
    expect(setEntry(base(), 'delay-1').entry).toBe('delay-1')
    expect(setEntry(base(), '').entry).toBe('')
  })
})

describe('setRelation', () => {
  it('patches a relation by index, preserving the rest', () => {
    const d = connect(base(), 'message-1', 'delay-1')
    const r = setRelation(d, 0, { condition: 'date_late', branch: 'b' })
    expect(r.relations[0]).toEqual({ from_block: 'message-1', to_block: 'delay-1', condition: 'date_late', branch: 'b' })
    expect(d.relations[0].condition).toBe('pass')
  })
  it('out-of-range index returns doc unchanged', () => {
    const d = base()
    expect(setRelation(d, 3, { condition: 'pass' })).toBe(d)
  })
})

describe('findingsByTarget', () => {
  it('groups by block, block.button, relations[i], and tunnel', () => {
    const f = (where: string): Finding => ({ code: 'c', where, detail: 'd' })
    const g = findingsByTarget([f('message-1'), f('message-1.b1'), f('relations[2]'), f('entry'), f('exit_on[1]'), f('')])
    expect(g.blocks['message-1']).toHaveLength(2)
    expect(g.relations[2]).toHaveLength(1)
    expect(g.tunnel.map(x => x.where)).toEqual(['entry', 'exit_on[1]', ''])
  })
})

describe('findingsByTarget (where shapes of validate.py / lint.py)', () => {
  const f = (where: string): Finding => ({ code: 'c', where, detail: 'd' })
  it('lint where with [i] and nested paths go to the block', () => {
    const g = findingsByTarget([f('message-1.content.telegram.ru[0]'), f('message-1.buttons.b1.label.ru')])
    expect(g.blocks['message-1']).toHaveLength(2)
    expect(g.tunnel).toEqual([])
  })
  it('comma-joined where is attributed to each member block', () => {
    const x = f('message-1, delay-1')
    const g = findingsByTarget([x])
    expect(g.blocks['message-1']).toEqual([x])
    expect(g.blocks['delay-1']).toEqual([x])
    expect(Object.keys(g.blocks)).toEqual(['message-1', 'delay-1'])
  })
  it('a block whose id equals a tunnel field name still gets its findings', () => {
    const g = findingsByTarget([f('name'), f('status.b1'), f('version')])
    expect(Object.keys(g.blocks).sort()).toEqual(['name', 'status', 'version'])
    expect(g.tunnel).toEqual([])
  })
  it('entry, blocks and exit_on[i] are tunnel-level', () => {
    const g = findingsByTarget([f('entry'), f('blocks'), f('exit_on[0]'), f('')])
    expect(g.tunnel.map(x => x.where)).toEqual(['entry', 'blocks', 'exit_on[0]', ''])
    expect(g.blocks).toEqual({})
  })
})

describe('removeBlocks with button relations', () => {
  it('removing the source of a from_button relation drops that relation', () => {
    const doc = connect(base(), 'message-1', 'delay-1', 'b1')
    const r = removeBlocks(doc, ['message-1'], lay())
    expect(r.doc.relations).toEqual([])
  })
})

describe('roundtrip', () => {
  it('roundtrip keeps fields the canvas does not edit', () => {
    const doc = base(); const l = lay()
    const orig = frozen(doc)
    const a = addBlock(doc, 'ask', [1, 1], l)
    const u = updateBlock(a.doc, 'message-1', { content: { ru: { telegram: ['new'] } } })
    const r = removeBlocks(u, [a.id], a.layout)
    const expected = frozen(orig)
    expected.blocks['message-1'].content = { ru: { telegram: ['new'] } }
    expect(r.doc).toEqual(expected)
    expect(r.doc.sources).toEqual(orig.sources)
    expect(r.doc.campaign).toBe('c-1')
    expect(r.doc.blocks['message-1'].params).toEqual({ x_unknown: 7 })
    expect(r.doc.blocks['message-1'].buttons![0].score).toEqual({ a: 1 })
    expect(r.layout).toEqual(l)
    expect(doc).toEqual(orig)
  })
})

describe('freeSpot', () => {
  const overlaps = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < NODE_W && Math.abs(a[1] - b[1]) < NODE_H

  it('returns the wanted point when nothing is there', () => {
    expect(freeSpot({}, [10, 20])).toEqual([10, 20])
    expect(freeSpot({ a: [1000, 1000] }, [10, 20])).toEqual([10, 20])
  })

  it('steps down past an occupied bounding box without overlapping it', () => {
    const at = freeSpot({ a: [10, 20] }, [10, 20])
    expect(at[0]).toBe(10)
    expect(at[1]).toBeGreaterThanOrEqual(20 + NODE_H + NODE_GAP)
    expect(overlaps(at, [10, 20])).toBe(false)
  })

  it('a partial overlap (shifted right/down by less than a card) still counts as occupied', () => {
    const at = freeSpot({ a: [0, 0] }, [NODE_W - 5, NODE_H - 5])
    expect(overlaps(at, [0, 0])).toBe(false)
  })

  it('many successive adds never overlap each other or the existing blocks', () => {
    let layout: Layout = { 'message-1': [0, 0] }
    for (let i = 0; i < 30; i++) {
      const at = freeSpot(layout, [0, 0])
      for (const p of Object.values(layout)) expect(overlaps(at, p)).toBe(false)
      layout = { ...layout, [`n${i}`]: at }
    }
  })

  it('uses measured sizes when given', () => {
    const at = freeSpot({ a: [0, 0] }, [0, 0], { a: { w: 240, h: 400 } })
    expect(at[1]).toBeGreaterThanOrEqual(400 + NODE_GAP)
  })

  it('is bounded: a fully occupied field still returns a point', () => {
    const layout: Layout = {}
    for (let x = -10; x < 10; x++) for (let y = -60; y < 60; y++) layout[`${x}_${y}`] = [x * 100, y * 60]
    expect(freeSpot(layout, [0, 0])).toHaveLength(2)
  })
})

describe('fallbackPosition / effectiveLayout (блоки без позиции)', () => {
  it('fallbackPosition is the 4-column grid used for blocks without a layout entry', () => {
    expect(fallbackPosition(0)).toEqual([0, 0])
    expect(fallbackPosition(3)).toEqual([900, 0])
    expect(fallbackPosition(5)).toEqual([300, 200])
  })

  it('effectiveLayout fills missing positions by block order and keeps given ones', () => {
    expect(effectiveLayout(base(), { 'filter-1': [7, 8] })).toEqual({
      'message-1': [0, 0], 'filter-1': [7, 8], 'delay-1': [600, 0],
    })
  })

  it('freeSpot over an effective layout steps past a block that has no stored position', () => {
    const eff = effectiveLayout(base(), {})
    const at = freeSpot(eff, [0, 0])
    for (const p of Object.values(eff)) {
      expect(Math.abs(at[0] - p[0]) < NODE_W && Math.abs(at[1] - p[1]) < NODE_H).toBe(false)
    }
  })
})

describe('freeSpot inside a visible area', () => {
  const view = { x: 0, y: 0, w: 800, h: 500 }
  const overlaps = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < NODE_W && Math.abs(a[1] - b[1]) < NODE_H

  it('wanted point inside the view and free is kept as is', () => {
    expect(freeSpot({}, [100, 100], {}, view)).toEqual([100, 100])
  })

  it('an occupied wanted point gives the nearest free spot that is still inside the view', () => {
    const at = freeSpot({ a: [100, 100] }, [100, 100], {}, view)
    expect(inView(at, view)).toBe(true)
    expect(overlaps(at, [100, 100])).toBe(false)
  })

  it('successive adds stay inside the view until it is full, then land outside', () => {
    let layout: Layout = {}
    let inside = 0
    for (let i = 0; i < 40; i++) {
      const at = freeSpot(layout, [280, 190], {}, view)
      for (const p of Object.values(layout)) expect(overlaps(at, p)).toBe(false)
      layout = { ...layout, [`n${i}`]: at }
      if (inView(at, view)) inside += 1
    }
    expect(inside).toBeGreaterThanOrEqual(6)
    expect(inView(freeSpot(layout, [280, 190], {}, view), view)).toBe(false)
  })

  it('a wanted point outside the view is pulled inside', () => {
    expect(inView(freeSpot({}, [5000, 5000], {}, view), view)).toBe(true)
  })
})
