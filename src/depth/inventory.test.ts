import { describe, expect, it } from 'vitest'
import type { Entity, Link } from '../lab/geometry'
import { inventory } from './inventory'

function node(id: string, layer: Entity['layer'] = 0): Entity {
  return { id, layer, label: id, group: 'test', source: 'test' }
}
const edge = node('machine:edge-1')
const compute = node('machine:compute-1')
const gateway = node('workload:Demo Gateway', 1)
const floor = node('workload:Renderer', 1)
function place(a: Entity, b: Entity): Link {
  return { from: a.id, to: b.id, kind: 'runs-on', source: 'registry' }
}
const active = [edge, compute, gateway, floor]
const assignments = [place(gateway, edge), place(floor, compute)]

describe('Network inventory', () => {
  it('shows one configured overlay path between hosts and no inferred cable', () => {
    const { devices, links } = inventory(active, assignments)
    expect(devices.map((d) => d.id)).toEqual([edge.id, compute.id])
    expect(links).toEqual([
      expect.objectContaining({
        from: edge.id,
        to: compute.id,
        kind: 'overlay',
        source: expect.stringContaining('renderer'),
      }),
    ])
  })
  it('omits paths with missing, changed or ambiguous endpoints', () => {
    expect(inventory([edge, compute], []).links).toEqual([])
    expect(inventory([gateway, floor, edge], assignments).links).toEqual([])
    expect(inventory(active, [place(gateway, compute), place(floor, compute)]).links).toEqual([])
    expect(inventory(active, [place(gateway, compute), ...assignments]).links).toEqual([])
  })
  it('keeps planned hardware out of measured interfaces and domains', () => {
    const { devices } = inventory([node('machine:archive'), node('machine:spare')], [])
    for (const d of devices) {
      expect(d.note?.source).toContain('inventory')
      expect(d.interfaces).toEqual([])
      expect(d.power).toBeUndefined()
      expect(d.failure).toBeUndefined()
      expect(d.site).toBeUndefined()
      expect(d.overlay).toBeUndefined()
    }
  })
  it('keeps device facts sourced, avoiding site inference from overlay or egress', () => {
    const [desk, region, sandbox, unknown] = inventory(
      ['desk', 'region-b', 'sandbox', 'new'].map((id) => node('machine:' + id)),
      [],
    ).devices
    expect(desk.interfaces[0].source).toContain('inventory')
    expect(desk.site).toBeUndefined()
    expect(region.site?.label).toContain('регион')
    expect(region.failure).toBeUndefined()
    expect(sandbox.site).toBeUndefined()
    expect(unknown).toEqual({ id: 'machine:new', interfaces: [] })
    expect(inventory([], [])).toEqual({ devices: [], links: [] })
  })
})
