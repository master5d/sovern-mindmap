import { clamp, origin, project, pan, type Point, type Camera, type Item } from '../lab/geometry'

export function changeTilt(camera: Camera, tilt: number, anchor?: Point) {
  const next = { ...camera, tilt }
  if (!anchor) return next
  const before = project(anchor, camera)
  const after = project(anchor, next)
  return pan(next, before.x - after.x, before.y - after.y)
}

const tau = 2 * Math.PI
const heights = [-184, 0, 184]
const radii = [138, 228, 360]
const axisRadius = 432
// The default yaw is -45°. The three corners then read left, top, right.
const angles = [7, -1, 3].map((n) => (n * tau) / 12 - tau / 24)
const names = ['INTENT', 'PRINCIPLES', 'ROADMAP · DRAFT']

/** Assign a whole snapshot (or the union of timeline frames) before filtering.
 * Never write to the rectangular layout's persisted slot table. */
export function weave(items: Item[]): Item[] {
  const rings = radii.map((_, layer) =>
    items.filter((n) => n.layer === layer).sort((a, b) => a.id.localeCompare(b.id, 'en')),
  )
  return rings.flatMap((ring, layer) =>
    ring.map((n, i) => {
      const angle = (tau * (i + (layer === 1 ? 0.5 : 0))) / ring.length - tau / 8
      // Stagger dense rings slightly so neighbours don't stack at the sides in ISO.
      const stagger = ring.length > [11, 20, 42][layer] ? (i % 2 === 0 ? 12 : -12) : 0
      const r = radii[layer] + stagger
      return { ...n, carpet: true, x: r * Math.cos(angle), y: r * Math.sin(angle), z: heights[layer] }
    }),
  )
}

export function carpetFit(camera: Camera, w: number, h: number): Camera {
  // Upper bound of R*cos(tilt)+Z*sin(tilt) for any camera tilt.
  const reach = Math.hypot(axisRadius, heights[2])
  return {
    ...camera,
    center: origin,
    scale: clamp(Math.min((w - 124) / (2 * axisRadius), (h - 70) / (2 * reach)), 0.08, 4),
  }
}

function layers(camera: Camera, layer: number) {
  if (layer >= 0) return [layer]
  // Collapse the three marks into one at the same XY when viewed from above.
  return 184 * Math.sin(camera.tilt) * camera.scale < 15 ? [1] : [2, 1, 0]
}

export function anchors(camera: Camera, layer: number) {
  const levels = layers(camera, layer)
  return angles.flatMap((a, index) =>
    levels.map((level) => ({
      ...project(
        { x: axisRadius * Math.cos(a), y: axisRadius * Math.sin(a), z: heights[level] },
        camera,
      ),
      index,
    })),
  )
}

function diamond(ctx: CanvasRenderingContext2D, a: number, r: number, radial: number, tangent: number) {
  const c = Math.cos(a),
    s = Math.sin(a)
  ctx.moveTo((r - radial) * c, (r - radial) * s)
  ctx.lineTo(r * c + tangent * s, r * s - tangent * c)
  ctx.lineTo((r + radial) * c, (r + radial) * s)
  ctx.lineTo(r * c - tangent * s, r * s + tangent * c)
  ctx.closePath()
}

export function tapestry(
  ctx: CanvasRenderingContext2D,
  items: Item[],
  camera: Camera,
  w: number,
  h: number,
  dpr: number,
  layer: number,
  pillar: number,
  progress: number,
): void {
  const width = Math.round(w * dpr),
    height = Math.round(h * dpr)
  if (ctx.canvas.width !== width || ctx.canvas.height !== height) {
    ctx.canvas.width = width
    ctx.canvas.height = height
  }
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, width / 2, height / 2)
  ctx.clearRect(-w / 2, -h / 2, w, h)
  const style = getComputedStyle(ctx.canvas)
  const colors = ['intent', 'principles', 'roadmap'].map((n) =>
    style.getPropertyValue('--weave-' + n).trim(),
  )
  const scale = camera.scale,
    tilt = Math.cos(camera.tilt)
  const levels = layers(camera, layer)
  const fade = clamp(progress * 1.8, 0, 1)
  const opacity = fade * (pillar < 0 ? 1 : 0.4)
  const sx = scale * Math.cos(camera.yaw),
    sy = scale * Math.sin(camera.yaw)
  function plane(level: number) {
    const p = project({ x: 0, y: 0, z: heights[level] }, camera)
    ctx.transform(sx, sy * tilt, -sy, sx * tilt, p.x, p.y)
  }
  // One continuous braid per visible plane. Draw the three interlaced
  // strands in native plane coordinates to keep their spacing under rotation.
  for (const level of levels) {
    ctx.save()
    plane(level)
    for (let k = 0; k < 3; k++) {
      ctx.globalAlpha =
        fade * (pillar === k ? 0.95 : pillar >= 0 ? 0.13 : levels.length === 1 ? 0.72 : 0.4)
      ctx.strokeStyle = colors[k]
      ctx.lineWidth = (pillar === k ? 1.6 : 0.85) / scale
      ctx.beginPath()
      for (let i = 0; i <= 384; i++) {
        const a = (i * tau) / 384,
          r = 407 + 9 * Math.cos(24 * a + (k * tau) / 3)
        ctx.lineTo(r * Math.cos(a), r * Math.sin(a))
      }
      ctx.stroke()
      ctx.beginPath()
      for (let i = k; i < 72; i += 3) diamond(ctx, (i * tau) / 72, 426, 7, 10)
      ctx.stroke()
    }
    ctx.restore()
  }
  // Facets surround actual nodes only. No lines bridging unrelated entities.
  for (let k = 0; k < 3; k++) {
    if (layer >= 0 && layer !== k) continue
    ctx.save()
    plane(k)
    ctx.globalAlpha = opacity * (levels.length === 1 ? 0.39 : 0.23)
    ctx.strokeStyle = colors[k]
    ctx.lineWidth = 0.75 / scale
    ctx.beginPath()
    for (const n of items) {
      if (n.layer !== k) continue
      const a = Math.atan2(n.y, n.x),
        r = Math.hypot(n.x, n.y)
      diamond(ctx, a, r, [37, 34, 26][k], [36, 32, 22][k])
    }
    ctx.stroke()
    ctx.restore()
  }
  // A single open medallion, intentionally different from clickable glyphs.
  ctx.save()
  plane(layer < 0 ? 1 : layer)
  ctx.globalAlpha = opacity * 0.78
  ctx.lineWidth = 0.95 / scale
  for (let k = 0; k < 3; k++) {
    ctx.strokeStyle = colors[k]
    ctx.beginPath()
    for (let i = k; i < 12; i += 3) {
      const a = (i * tau) / 12
      diamond(ctx, a, 53, 37, 12)
      diamond(ctx, a, 53, 24, 7)
    }
    ctx.stroke()
  }
  ctx.restore()

  const marks = anchors(camera, layer)
  for (let i = 0; i < 3; i++) {
    const points = marks.filter((n) => n.index === i)
    const top = points[0]
    const bottom = points[points.length - 1]
    const active = pillar === i
    ctx.globalAlpha = fade * (active || pillar < 0 ? 1 : 0.45)
    ctx.strokeStyle = colors[i]
    ctx.lineWidth = active ? 2.5 : 1.45
    ctx.setLineDash(i === 2 ? [4, 3] : [])
    if (points.length > 1) {
      ctx.beginPath()
      ctx.moveTo(top.x, top.y)
      ctx.lineTo(bottom.x, bottom.y)
      ctx.stroke()
    }
    const r = active ? 13 : 10
    for (const { x, y } of points) {
      ctx.fillStyle = 'white'
      ctx.beginPath()
      ctx.arc(x, y, r + 2, 0, tau)
      ctx.fill()
      const sides = [3, 4, 6][i]
      ctx.beginPath()
      for (let j = 0; j < sides; j++)
        ctx.lineTo(x + r * Math.sin((tau * j) / sides), y - r * Math.cos((tau * j) / sides))
      ctx.closePath()
      ctx.stroke()
    }
    ctx.setLineDash([])
    // Label the outward end once, even when a pillar spans all planes.
    const above = Math.sin(angles[i] + camera.yaw) <= 0
    const anchor = above ? top : bottom
    if (Math.abs(anchor.x) > w / 2 || Math.abs(anchor.y) > h / 2) continue
    ctx.font = '600 10px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const label = names[i],
      half = ctx.measureText(label).width / 2 + 5
    const outward = Math.cos(angles[i] + camera.yaw) * half
    const x = clamp(anchor.x + outward, -w / 2 + half, w / 2 - half),
      y = anchor.y + (above ? -1 : 1) * (r + 12)
    ctx.fillStyle = 'white'
    ctx.fillRect(x - half, y - 8, half * 2, 16)
    ctx.fillStyle = colors[i]
    ctx.fillText(label, x, y)
  }
  ctx.restore()
}
