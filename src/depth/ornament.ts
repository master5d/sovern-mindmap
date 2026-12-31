import { glyphSeed, seal } from './motif'

type XY = [number, number]
const tau = Math.PI * 2

// Three shared forms: pointed trefoil, stepped cross and six folded leaves.
// Geometry is decorative. Only curated pillar bindings express affiliation.
export function pillarPath(index: number, radius: number): XY[] {
  const profile = [
    [1, .65, .45, .38, .45, .65],
    [1, .94, .6, .72, .6, .94],
    [1, .74, .4, .56, .4, .74],
  ][index]
  const count = [3, 4, 6][index] * profile.length
  return Array.from({ length: count }, (_, i) => {
    const a = tau * i / count
    const r = radius * profile[i % profile.length]
    return [Math.sin(a) * r, -Math.cos(a) * r]
  })
}

// Each ray of the project seal is cut by one of the three repeating profiles.
// Blend rather than replace: retain the project's original phase and lobes.
export function rosette(id: string, radius: number): XY[] {
  const seed = glyphSeed(id) >>> 0
  const profiles = [0, 1, 2].map(i => pillarPath(i, 1))
  return seal(id, radius).map(([x, y], i) => {
    const curve = profiles[(i + seed) % 3]
    const [u, v] = curve[(i + (seed >>> 11)) % curve.length]
    const scale = .85 + .34 * Math.hypot(u, v)
    return [x * scale, y * scale]
  })
}

// Follow the same branch at every depth. Directories expose a continuous
// arc of the parent rosette. A file keeps its directory's arc as a small tag.
export function fragment(id: string, path: string, directory: boolean, radius: number) {
  const points = rosette(id, radius)
  const parts = path.split(/[\\/]/).filter(Boolean)
  if (!directory) parts.pop()
  let start = 0
  let count = points.length
  for (const part of parts) {
    const next = Math.max(3, Math.ceil(count * .65))
    start += (glyphSeed(part) >>> 0) % (count - next + 1)
    count = next
  }
  return points.slice(start, start + count)
}

// Each strand preserves the parent's entire silhouette. The two loops
// overlap at the centre, with direction following the edge.
export function braid(from: string, to: string, radius: number) {
  return [from, to].map((id, i) => rosette(id, radius).map(
    ([x, y]): XY => [x + (i ? 1 : -1) * radius * .35, y],
  ))
}

export function strokePath(ctx: CanvasRenderingContext2D, points: XY[], closed = true) {
  ctx.beginPath()
  for (const [x, y] of points) ctx.lineTo(x, y)
  if (closed) ctx.closePath()
  ctx.stroke()
}

export function drawEvolution(ctx: CanvasRenderingContext2D, radius: number, evolution?: number) {
  if (evolution === undefined || !Number.isFinite(evolution) || radius < 2) return
  ctx.save()
  ctx.strokeStyle = '#17766c'
  ctx.lineWidth = Math.min(2, Math.max(1, radius * .09))
  ctx.beginPath()
  ctx.arc(0, 0, radius + 1, -Math.PI / 2, -Math.PI / 2 + tau * (.08 + .9 * Math.min(1, Math.max(0, evolution))))
  ctx.stroke()
  if (radius >= 9) {
    const steps = Math.min(6, Math.floor(evolution * 6 + 1e-6))
    ctx.lineWidth = Math.max(1, radius * .045)
    for (let i = 0; i < steps; i++) {
      ctx.rotate(tau / 6)
      const h = radius * .83
      strokePath(ctx, [[0, -radius], [radius * .08, -h], [0, -radius * .67], [-radius * .08, -h]])
    }
  }
  ctx.restore()
}
