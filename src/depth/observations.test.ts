import { it, expect } from 'vitest'
import { observe, rates } from './observations'
import { parseLive } from './live'
import type { Item } from '../lab/geometry'
import type { NetLink } from './network'
const machine = 'machine:edge-1',
  from = 'workload:Demo Gateway'
const links = [{ from, to: machine, kind: 'placement' }] as NetLink[]
const items = [
  { id: machine, layer: 0 },
  { id: 'machine:desk', layer: 0 },
] as Item[]
const transport = { direct: 1, relay: 2, unknown: 0, rx: 1000, tx: 900 }
const node = {
  machine,
  seen: 991,
  fresh: true,
  cpu: 0,
  ram: -1,
  disk: 102,
  checks: [
    { key: 'gateway', up: false, ms: 42, raw: 'hidden' },
    { key: 'caption', up: true },
  ],
}
const sample = { at: 1000, sessions: null, transport, nodes: [node] }
it('keeps only bounded metrics and checks matching the reporting host', () => {
  const data = parseLive(sample, items, 1000)
  expect(data.nodes?.[0]).toEqual({
    machine,
    seen: 991,
    fresh: true,
    cpu: 0,
    checks: [{ key: 'gateway', up: false, ms: 42 }],
  })
  expect(observe(from, links, data).state).toBe('fail')
  expect(observe(machine, links, data).state).toBe('fresh')
  expect(observe(from, [], data).state).toBe('unknown')
  expect(observe(from, [...links, ...links], data).state).toBe('unknown')
  expect(observe(from, links, null).state).toBe('unknown')
  expect(
    observe(from, links, parseLive({ ...sample, nodes: [{ ...node, seen: 910 }] }, items, 1000)).state,
  ).toBe('stale')
})
it('does not show a rate after reset, missing data, duplicate sample or long gap', () => {
  const data = parseLive(sample, items, 1000)
  const next = { ...data, at: 1015, transport: { ...transport, rx: 2500 } }
  expect(rates(data, next)).toEqual({ rx: 800, tx: 0 })
  expect(
    rates(
      { ...data, transport: { ...transport, sampledAt: 1000000 } },
      { ...next, transport: { ...next.transport, sampledAt: 1012000 } },
    ),
  ).toEqual({ rx: 1000, tx: 0 })
  expect(rates(data, null)).toBeUndefined()
  expect(rates(data, data)).toBeUndefined()
  expect(rates(data, { ...next, at: 1031 })).toBeUndefined()
  expect(rates(data, { ...next, transport: { ...transport, tx: 0 } })).toBeUndefined()
  expect(
    parseLive({ ...sample, transport: { ...transport, relay: -1 } }, items, 1000).transport,
  ).toBeUndefined()
})
