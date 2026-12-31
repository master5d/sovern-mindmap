import { it, expect } from 'vitest'
import { networkDiff } from './networkDiff'
import { topology } from './network'
import type { Entity } from '../lab/geometry'
import type { LiveData } from './live'
const host = (id: string): Entity => ({ id, label: id, layer: 0, group: 'machine', source: 'test' })
const a = host('machine:edge-1'),
  b = host('machine:other')
const job: Entity = { ...host('workload:Demo Gateway'), layer: 1, targetHost: a.id }
const nodes = [a, b, job]
const links = topology(nodes, [{ from: job.id, to: a.id, kind: 'runs-on', source: 'test' }]).links
const report = { machine: a.id, fresh: true, seen: 955, checks: [{ key: 'gateway' as const, up: true }] }
const data: LiveData = { at: 1000, sessions: null, nodes: [report] }
it('requires a fresh matching check, not just a host report or same target', () => {
  expect(networkDiff(nodes, links, true, data)[0].state).toBe('verified')
  expect(networkDiff(nodes, links, false, data)[0].observed).toBe('off')
  expect(networkDiff(nodes, links, true, { ...data, nodes: null })[0].observed).toBe('unavailable')
  for (const r of [
    { ...report, checks: [] },
    { ...report, fresh: false },
    { ...report, machine: b.id },
  ]) {
    expect(networkDiff(nodes, links, true, { ...data, nodes: [r] })[0].state).toBe('unverified')
  }
})
it('distinguishes failed checks, unknown placement and mismatched intent', () => {
  const failure = { ...data, nodes: [{ ...report, checks: [{ key: 'gateway' as const, up: false }] }] }
  expect(networkDiff(nodes, links, true, failure)[0].state).toBe('failure')
  const changed = [a, b, { ...job, targetHost: b.id }]
  expect(networkDiff(changed, links, true, data)[0]).toMatchObject({ state: 'drift', observed: 'pass' })
  expect(networkDiff(changed, links, true, failure)[0]).toMatchObject({
    state: 'drift',
    observed: 'fail',
  })
  expect(networkDiff(nodes, [], true, data)[0].state).toBe('gap')
  expect(networkDiff(nodes, [...links, { ...links[0], to: b.id }], true, data)[0].state).toBe('gap')
  expect(networkDiff([a, { ...job, targetHost: b.id }], links, true, data)[0].state).toBe('gap')
})
