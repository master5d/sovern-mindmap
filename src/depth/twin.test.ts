import { expect, it } from 'vitest'
import type { Entity } from '../lab/geometry'
import { topology, type NetLink } from './network'
import { simulate } from './twin'

const edge = 'machine:edge-1'
const compute = 'machine:compute-1'
const gateway = 'workload:Demo Gateway'
const watch = 'workload:Dashboard'
const floor = 'workload:Renderer'
const gap = 'workload:unknown'
const cloud = 'external:cloud'
const nodes: Entity[] = [edge, compute, gateway, watch, floor, gap, cloud].map((id) => ({
  id,
  label: id,
  group: 'fixture',
  source: 'test',
  layer: id.startsWith('machine:') ? 0 : 1,
}))
const { links } = topology(
  nodes,
  [gateway, watch, floor].map((from) => ({
    from,
    to: from === floor ? compute : edge,
    kind: 'runs-on',
    source: 'test',
  })),
)
const link = (kind: NetLink['kind']) => links.find((l) => l.kind === kind)!
const tail = link('route'),
  external = link('external'),
  loop = link('local')
const run = (off: string[] = [], cut: NetLink[] = []) =>
  simulate(nodes, links, new Set(off), new Set(cut))

it('loses only registered workloads on the edge and its outgoing routes', () => {
  const state = run([edge])
  expect(state.down).toEqual(new Set([edge, gateway, watch]))
  expect(state.blocked).toEqual(new Set([tail, external, loop]))
  expect(state.affected.size + state.alternatives.size).toBe(0)
  expect(state.uncertain).toEqual(new Set([gap]))
})
it('keeps the gateway when Compute fails and distinguishes a candidate from Caption', () => {
  const state = run([compute])
  expect(state.down).toEqual(new Set([compute, floor]))
  expect(state.affected).toEqual(new Set([gateway]))
  expect(state.alternatives.get(gateway)).toEqual([external])
  expect(run([cloud]).alternatives.get(gateway)).toEqual([tail])
  expect(run([], [loop]).alternatives.size).toBe(0)
})
it('handles overlapping failures, explicit services and reversible cuts without sticky state', () => {
  const initial = run()
  const state = run([compute, floor, gap], [tail, external])
  expect(state.blocked).toEqual(new Set([tail, external]))
  expect(state.alternatives.size + state.uncertain.size).toBe(0)
  expect(run([floor]).down).toEqual(new Set([floor]))
  expect(run([], [tail]).down.size).toBe(0)
  expect(run()).toEqual(initial)
})
it('leaves partial replica loss uncertain and skips dangling targets', () => {
  const second = { ...link('placement'), to: compute }
  const missing = { ...external, to: 'external:missing' }
  const scenario = (off: string[]) =>
    simulate(
      nodes,
      [...links, second, second, missing],
      new Set([...off, missing.to]),
      new Set([missing, second]),
    )
  expect(scenario([edge]).uncertain).toEqual(new Set([gap, gateway]))
  expect(scenario([compute, edge]).down.has(gateway)).toBe(true)
  expect(scenario([])).toEqual(run())
})
