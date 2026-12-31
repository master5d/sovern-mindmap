import { pillarPath } from './ornament'

const tau = Math.PI * 2
const repeats = [3, 4, 6]
const profiles = repeats.map((_, i) => pillarPath(i, 1))

// Draw in plane coordinates. The same contour recurs in each lobe at closer zoom.
function trace(ctx: CanvasRenderingContext2D, index: number, x: number, y: number, r: number, a: number) {
  const c = Math.cos(a) * r, s = Math.sin(a) * r
  const points = profiles[index]
  for (let j = 0; j < points.length; j++) {
    const [u, v] = points[j]
    const px = x + u * c - v * s, py = y + u * s + v * c
    if (j === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

export function blossom(
  ctx: CanvasRenderingContext2D, index: number, x: number, y: number,
  radius: number, rotation: number, pixels: number,
) {
  trace(ctx, index, x, y, radius, rotation)
  if (pixels < 7) return
  const count = repeats[index]
  trace(ctx, index, x, y, radius * 0.46, rotation + Math.PI / count)
  if (pixels < 20) return
  for (let j = 0; j < count; j++) {
    const a = rotation - tau / 4 + (tau * j) / count
    trace(ctx, index, x + radius * 0.72 * Math.cos(a), y + radius * 0.72 * Math.sin(a),
      radius * 0.17, a + tau / 4)
  }
}

// Three interlaced strands. They are continuous decoration around a plane,
// never a path from a node to a pillar. Do not infer any bindings from layer.
export function border(
  ctx: CanvasRenderingContext2D, index: number, radius: number, angle: number, scale: number,
) {
  const amplitude = radius * 0.022
  for (let j = 0; j <= 384; j++) {
    const a = (j * tau) / 384
    const r = radius + amplitude * Math.cos(24 * a + (index * tau) / 3)
    if (j === 0) ctx.moveTo(r, 0)
    else ctx.lineTo(r * Math.cos(a), r * Math.sin(a))
  }
  ctx.closePath()
  const count = radius * scale < 175 ? 4 : 8
  for (let i = 0; i < count; i++) {
    const a = angle + (i + 0.5) * tau / count
    const d = radius * 1.061
    blossom(ctx, index, d * Math.cos(a), d * Math.sin(a), radius * 0.031, a + tau / 4, radius * scale * 0.031)
  }
}
