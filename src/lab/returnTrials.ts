export const projects = ['Atlas', 'Canvas', 'Library', 'Planner']
export type Trial = { target: string; marks: boolean; choices: string[] }
export type ReturnResult = { marks: boolean; errors: number; elapsed: number }

function shuffle<T>(array: T[], random: () => number) {
  const copy = array.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

// Each project appears once per condition and each position once per condition.
// Two projects start with the mark, two without. Repeat in the opposite condition.
export function createTrials(random = Math.random): Trial[] {
  const targets = shuffle(projects, random)
  const positions = shuffle([0, 1, 2, 3], random)
  const first = random() < 0.5
  return Array.from({ length: 8 }, (_, i) => {
    const j = i % 4
    const target = targets[j]
    const marks = (i < 4) === ([0, 3].includes(j) === first)
    const choices = shuffle(projects.filter(p => p !== target), random)
    choices.splice(positions[(j + (marks ? 2 : 0)) % 4], 0, target)
    return { target, choices, marks }
  })
}

export function summarize(results: ReturnResult[], marks: boolean) {
  const group = results.filter(r => r.marks === marks)
  const times = group.map(r => r.elapsed).sort((a, b) => a - b)
  if (times.length !== 4) throw new Error('Expected four trials per condition')
  return {
    mistakes: group.filter(r => r.errors > 0).length,
    clicks: group.reduce((sum, r) => sum + r.errors, 0),
    median: (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2,
  }
}
