import { expect, it } from 'vitest'
import { fabricGroup } from './fabricGroup'
import { initial, project } from '../lab/geometry'
import { fabricScale } from './fabric'
import type { Item } from '../lab/geometry'
import type { NetLink } from './network'
const nodes: Item[] = ['a', 'b', 'local', 'other', 'peer', 'third'].map((id, i) => ({
  id,
  label: id,
  source: 'test',
  group: 'demo',
  layer: i < 2 ? 0 : 1,
  x: 0,
  y: 0,
  z: 0,
}))
function link(from: string, to: string, kind: NetLink['kind'] = 'route'): NetLink {
  return { from, to, kind, evidence: 'registry', label: kind, source: 'test', detail: '' }
}
const links = [
  link('local', 'a', 'placement'),
  link('other', 'a', 'placement'),
  link('peer', 'b', 'placement'),
  link('local', 'local', 'local'),
  link('peer', 'local'),
  link('peer', 'third'),
  link('local', 'absent'),
]
it('keeps incoming and loopback edges, excluding dangling links and second hops', () => {
  const fan = fabricGroup('a', nodes, links)!
  expect(fan.nodes.map((n) => n.id)).toEqual(['a', 'local', 'other', 'peer'])
  expect(fan.links).toEqual([links[0], links[1], links[3], links[4]])
  expect([...fan.peers]).toEqual(['peer'])
  expect(fabricGroup('a', [...nodes].reverse(), links)?.nodes).toEqual(fan.nodes)
  expect(nodes.every((n) => n.x === 0)).toBe(true)
})
it('does not create groups from a route without placement', () => {
  expect(fabricGroup('third', nodes, links)).toBeUndefined()
  expect(fabricGroup('a', nodes.slice(1), links)).toBeUndefined()
})
it('keeps a busy host clear of the inner ring through an ISO turn', () => {
  const jobs = Array.from({ length: 30 }, (_, i) => ({ ...nodes[2], id: 'job' + i }))
  const group = fabricGroup(
    'a',
    [nodes[0], ...jobs],
    jobs.map((n) => link(n.id, 'a', 'placement')),
  )!
  for (let i = 0; i < 36; i++) {
    const yaw = (i * Math.PI) / 18
    const camera = { ...initial, tilt: 0.77, yaw, scale: fabricScale(group.nodes, yaw, 1056, 768) }
    const [host, ...points] = group.nodes.map((n) => project(n, camera))
    for (const p of points) expect(Math.hypot(p.x - host.x, p.y - host.y)).toBeGreaterThan(32)
  }
})
