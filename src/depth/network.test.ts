import { describe, expect, it } from 'vitest'
import type { Entity, Link } from '../lab/geometry'
import { topology } from './network'

function node(id: string, layer: Entity['layer']): Entity {
  return { id, label: id, layer, group: 'test', source: 'test' }
}
const edge = node('machine:edge-1', 0)
const compute = node('machine:compute-1', 0)
const gw = node('workload:Demo Gateway', 1)
const floor = node('workload:Renderer', 1)
const caption = node('workload:Captioning', 1)
function runs(a: Entity, b: Entity): Link {
  return { from: a.id, to: b.id, kind: 'runs-on', source: 'host_now' }
}
describe('Network Lens', () => {
  it('separates placement, configured routes and documented cloud use', () => {
    const nodes = [gw, floor, caption, edge, compute]
    const { links, zones, gaps } = topology(nodes, [
      runs(gw, edge),
      runs(floor, compute),
      runs(caption, compute),
    ])
    expect(gaps).toEqual([])
    expect(links.filter((l) => l.evidence === 'registry')).toHaveLength(3)
    expect(links.find((l) => l.kind === 'route')).toMatchObject({
      from: gw.id,
      to: floor.id,
      evidence: 'config',
    })
    expect(links.find((l) => l.kind === 'local')).toMatchObject({
      from: gw.id,
      to: gw.id,
      conflict: expect.stringContaining('Compute'),
    })
    expect(links.find((l) => l.kind === 'external')).toMatchObject({
      to: 'external:cloud',
      evidence: 'design',
    })
    expect(zones.flatMap((z) => z.ids).sort()).toEqual(
      [...nodes.map((n) => n.id), 'external:cloud'].sort(),
    )
    expect(links.every((l) => l.source.length)).toBe(true)
  })
  it('rejects dangling placements, code links and missing hosts as evidence of network routes', () => {
    const project = node('project:test', 2)
    const { links, gaps, zones } = topology(
      [compute, gw, project],
      [runs(gw, edge), runs(project, compute), { ...runs(gw, compute), kind: 'call' }],
    )
    expect(links).toEqual([])
    expect(gaps).toEqual([gw.id])
    expect(zones.find((z) => z.id === 'unknown')?.ids).toEqual([gw.id])
    expect(topology([], [])).toEqual({ links: [], gaps: [], zones: [] })
  })
  it('keeps unclassified machines and their services visible without inventing a zone or stale route', () => {
    const extra = node('machine:extra', 0)
    const { zones, links, gaps } = topology([extra, gw], [runs(gw, extra)])
    expect(zones).toMatchObject([{ id: 'unknown', ids: [extra.id, gw.id] }])
    expect(links.map((l) => l.kind)).toEqual(['placement'])
    expect(gaps).toEqual([])
  })
  it('omits the discrepancy and local floor route when the corresponding assignments are absent', () => {
    const { links } = topology([gw, edge, caption], [runs(gw, edge), runs(caption, edge)])
    expect(links.some((l) => l.conflict || l.kind === 'route')).toBe(false)
  })
})
