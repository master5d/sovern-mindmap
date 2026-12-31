import { describe, expect, it } from 'vitest'
import { braid, fragment, pillarPath, rosette } from './ornament'

describe('Living Ornament', () => {
  const a = 'project:atlas'
  const b = 'project:library'

  it('uses distinct three-, four- and sixfold silhouettes within the assigned radius', () => {
    for (const [i, n] of [3, 4, 6].entries()) {
      const points = pillarPath(i, 10)
      expect(points.filter(([x, y]) => Math.hypot(x, y) > 9.99)).toHaveLength(n)
      expect(points.every(([x, y]) => Math.hypot(x, y) <= 10.0001)).toBe(true)
    }
  })

  it('cuts a nested directory from its parent and passes it to the file', () => {
    const root = rosette(a, 24)
    const folder = fragment(a, 'src', true, 24)
    const nested = fragment(a, 'src/lab', true, 24)
    expect(folder.length).toBeLessThan(root.length)
    expect(root).toEqual(expect.arrayContaining(folder))
    expect(folder).toEqual(expect.arrayContaining(nested))
    expect(fragment(a, 'src/lab/main.ts', false, 24)).toEqual(nested)
    expect(fragment(a, 'src\\lab\\main.ts', false, 24)).toEqual(nested)
    expect(fragment(b, 'src/lab/main.ts', false, 24)).not.toEqual(nested)
  })

  it('keeps both strands intact and changes only the affected parent', () => {
    const [left, right] = braid(a, b, 10)
    expect(left).toEqual(rosette(a, 10).map(([x, y]) => [x - 3.5, y]))
    expect(right).toEqual(rosette(b, 10).map(([x, y]) => [x + 3.5, y]))
    const other = braid(a, 'project:planner', 10)
    expect(other[0]).toEqual(left)
    expect(other[1]).not.toEqual(right)
    expect(braid(b, a, 10)).not.toEqual([left, right])
  })
})
