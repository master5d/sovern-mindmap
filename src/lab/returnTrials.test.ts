import { describe, expect, it } from 'vitest'
import { createTrials, projects, summarize } from './returnTrials'

describe('project return task', () => {
  for (const seed of [0, 0.3, 0.9]) {
    it('balances targets, positions and order at ' + seed, () => {
      const trials = createTrials(() => seed)
      expect(trials).toHaveLength(8)
      for (const marks of [true, false]) {
        const group = trials.filter(t => t.marks === marks)
        expect(group.map(t => t.target).sort()).toEqual([...projects].sort())
        expect(group.map(t => t.choices.indexOf(t.target)).sort()).toEqual([0, 1, 2, 3])
        expect(trials.slice(0, 4).filter(t => t.marks === marks)).toHaveLength(2)
      }
      for (const t of trials) expect([...t.choices].sort()).toEqual([...projects].sort())
    })
  }
  it('distinguishes incorrect returns from total misses and sorts times numerically', () => {
    const data = [1000, 90, 300, 200].map((elapsed, i) => ({ elapsed, errors: i % 3, marks: true }))
    expect(summarize(data, true)).toEqual({ mistakes: 2, clicks: 3, median: 250 })
    expect(() => summarize(data, false)).toThrow()
  })
})
