import { expect, it } from 'vitest'
import { arrange, type Item } from '../lab/geometry'
import { evidencePath } from './evidence'
import { demo } from './demo'
import { structure } from './history'
import { decodePlan, placeCarpet, storePlan } from './spatial'
import { weave } from './weave'

const base = arrange(demo().nodes)
const start = placeCarpet(base.items)
const sample = base.items.find(n => n.id === 'project:atlas')!
const extra = { ...sample, id: 'project:alpha', label: 'Alpha' }
const at = (nodes: Item[], id: string) => {
  const { x, y, z } = nodes.find(n => n.id === id)!
  return [x, y, z]
}

it('migrates without movement and preserves all 24 projects across insertion and reload', () => {
  expect(start.items).toEqual(weave(base.items))
  const next = placeCarpet([extra, ...base.items].reverse(), decodePlan(JSON.stringify(start.plan)))
  const projects = start.items.filter(n => n.layer === 2)
  expect(projects).toHaveLength(24)
  for (const n of projects) expect(at(next.items, n.id)).toEqual(at(start.items, n.id))
  expect(next.plan.seats[extra.id]).toBeDefined()
  expect(start.plan.seats[extra.id]).toBeUndefined()
})

it('holds removed positions across both maps and reclaims only on explicit reseeding', () => {
  const missing = base.items.filter(n => n.id !== sample.id)
  const next = placeCarpet([...missing, extra], start.plan)
  expect(next.plan.seats[sample.id]).toEqual(start.plan.seats[sample.id])
  expect(next.items.find(n => n.id === sample.id)).toBeUndefined()
  expect(next.plan.seats[extra.id]).not.toEqual(start.plan.seats[sample.id])
  const back = placeCarpet([...next.items, sample], next.plan)
  expect(at(back.items, sample.id)).toEqual(at(start.items, sample.id))
  expect(placeCarpet(next.items).plan.seats[sample.id]).toBeUndefined()
  const iso = arrange([...missing, extra], base.slots)
  const restored = arrange([...iso.items, sample], iso.slots)
  expect(at(restored.items,sample.id)).toEqual(at(base.items,sample.id))
  expect(at(restored.items,extra.id)).toEqual(at(iso.items,extra.id))
})

it('grows a dense ring across the stagger threshold without moving previous neighbours', () => {
  const make = (n: number) => Array.from({length:n},(_,i) => ({...sample,id:'project:'+i}))
  const old = placeCarpet(make(42))
  const next = placeCarpet(make(58),old.plan)
  for (const n of old.items) expect(at(next.items,n.id)).toEqual(at(old.items,n.id))
  for (const a of next.items) for (const b of next.items)
    if (a !== b) expect(Math.hypot(a.x-b.x,a.y-b.y)).toBeGreaterThan(40)
})

it('replays former members without moving live projects or mutating the current reservation', () => {
  const frame = { at: 1, rev:'1', machines:['a'], workloads:[], projects:['Atlas','Alpha','Past'] }
  const data = { origins:[], frames:[frame,{...frame,at:2,rev:'2',projects:['Alpha']}, {...frame,at:3,rev:'3'}] }
  const current = placeCarpet([extra],start.plan)
  const {frames} = structure(data,current.items,base.slots,true,current.plan)
  expect(at(frames[0].items,sample.id)).toEqual(at(start.items,sample.id))
  expect(at(frames[2].items,'project:past')).toEqual(at(frames[0].items,'project:past'))
  expect(frames[1].items.some(n=>n.id===sample.id)).toBe(false)
  for (const f of frames) expect(at(f.items,extra.id)).toEqual(at(current.items,extra.id))
  expect(current.plan.seats['project:past']).toBeUndefined()
})

it('rejects corrupt cache and stale writes', () => {
  expect(() => decodePlan('{')).toThrow()
  expect(() => decodePlan(JSON.stringify({version:1, revision:0, seats:{bad:{x:0,y:0,layer:2}}}))).toThrow()
  const store = window.localStorage
  const key = 'test-carpet-reservations'
  try {
    const raw = storePlan(store,key,null,start.plan)
    expect(decodePlan(raw)?.seats).toEqual(start.plan.seats)
    store.setItem(key,'newer')
    expect(() => storePlan(store,key,raw,start.plan)).toThrow()
    expect(store.getItem(key)).toBe('newer')
  } finally { store.removeItem(key) }
})

it('keeps the source and line attached to the same edge after compaction', () => {
  const edge = demo().edges.find(e => e.from === 'project:library' && e.to === sample.id)!
  const added = placeCarpet([...base.items,extra],start.plan)
  const compacted = placeCarpet(added.items)
  expect(at(compacted.items,edge.from)).not.toEqual(at(start.items,edge.from))
  for (const layout of [start,added,compacted]) {
    const consumer = layout.items.find(n => n.id === edge.from)!
    expect(evidencePath(consumer,edge)).toEqual({path:'repo/main.ts',line:1})
  }
})
