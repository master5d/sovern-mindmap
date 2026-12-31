import { braid, drawEvolution, fragment, rosette, strokePath } from '../depth/ornament'
import { outline } from '../depth/motif'
import { drawGlyph } from './art'
import { clamp, project, type Camera, type Item, type Link, type Point } from './geometry'

type Dot = { x: number; y: number; r: number; node: Item }
type Segment = { key: string; x: number; y: number; dx: number; dy: number }
const accent = '#c31a40'
const ink = ['#193871', '#c53440', '#c5a120', '#252434']

// Each connection has its own raised plane and lane, in orthographic world
// space. The extra dogleg prevents adjacent projects from sharing a riser.
export function projectRoute(a: Item, b: Item, i: number): Point[] {
  const z = a.z + 30 + ((i * 13) % 25)
  const axis = Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? 'x' : 'y'
  const across = axis === 'x' ? 'y' : 'x'
  const side = Math.sign(b[axis] - a[axis]) || 1
  const lane = (i % 2 ? -1 : 1) * (13 + ((i * 5) % 9)) * side
  const start = { ...a, z },
    end = { ...b, z }
  const elbow = { ...start, [across]: a[across] + lane }
  const corner = { ...end, [axis]: b[axis] - side * 20 }
  return [a, start, elbow, { ...elbow, [axis]: corner[axis] }, corner, end, b]
}

// Follow the projected polyline backwards to the first point outside the
// target. This also handles risers that vanish in the plan view.
function projectArrow(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
  radius: number,
  color: string,
) {
  const tip = points[points.length - 1]
  for (let j = points.length - 2; j >= 0; j--) {
    const a = points[j + 1],
      b = points[j]
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy)
    if (len < 0.01 || Math.hypot(b.x - tip.x, b.y - tip.y) < radius) continue
    const x = a.x - tip.x,
      y = a.y - tip.y,
      d = (x * dx + y * dy) / len
    const t = (Math.sqrt(Math.max(0, d * d + radius * radius - x * x - y * y)) - d) / len
    ctx.save()
    ctx.translate(a.x + t * dx, a.y + t * dy)
    ctx.rotate(Math.atan2(-dy, -dx))
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(-7, -3)
    ctx.lineTo(-6, 0)
    ctx.lineTo(-7, 3)
    ctx.fill()
    ctx.restore()
    return
  }
}

// The timeline overlay and the interactive canvas share a single glyph painter.
export function paintItem(
  g: CanvasRenderingContext2D, n: Item, radius: number, showMarks: boolean,
  origin = showMarks && n.id.startsWith('project:') ? n.id : undefined, depth = false,
) {
  if (origin && (depth || radius >= 8)) {
    // Keep the frame within the same sprite and hit radius. Far away, only
    // the owner's silhouette is readable. The path returns on approach.
    const points = outline(origin, radius)
    g.beginPath()
    for (const [x, y] of points) g.lineTo(x, y)
    g.closePath()
    g.lineJoin = 'round'
    g.lineWidth = clamp(radius * 0.04, 1, 1.8)
    g.strokeStyle = ink[3]
    g.stroke()
    if (radius >= 8) {
      if (depth && n.glyph !== origin) {
        const directory = n.layer === 2
        const arc = fragment(origin, n.glyph ?? n.id, directory, radius)
        g.strokeStyle = directory ? ink[0] : ink[1]
        g.lineWidth = clamp(radius * .09, 1.4, 3)
        g.lineCap = 'round'
        strokePath(g, arc, false)
        g.strokeStyle = ink[3]
        g.lineWidth = 1
      } else strokePath(g, rosette(origin, radius))
    }
    if (radius >= 12) drawGlyph(g, n.glyph ?? n.id, n.layer, radius * 0.36, 2)
  } else drawGlyph(g, n.glyph ?? n.id, n.layer, radius, 2)
  if (showMarks) drawEvolution(g, radius, n.evolution)
}

export function scene(items: Item[], edges: Link[], depth = false, showMarks = true, owner?: string) {
  const byId = new Map(items.map((n) => [n.id, n]))
  const carpet = !depth && items[0]?.carpet
  const groups = carpet
    ? []
    : [...new Set(items.map((n) => n.group))].map((g) =>
        items.filter((n) => n.group === g && !n.external),
      )
  const cache = new Map<string, HTMLCanvasElement>()
  let dots: Dot[] = []
  // Screen pixels relative to the canvas center, like hit(). Keep the nearest
  // segment per connection, but let the caller disambiguate crossing paths.
  const segments: Segment[] = []
  function hitEdges(x: number, y: number): string[] {
    const hits = new Map<string, number>()
    for (const { key, x: x0, y: y0, dx, dy } of segments) {
      const u = x - x0,
        v = y - y0
      const t = clamp((u * dx + v * dy) / (dx * dx + dy * dy), 0, 1)
      const distance = Math.hypot(u - t * dx, v - t * dy)
      if (distance <= 6 && distance < (hits.get(key) ?? Infinity)) hits.set(key, distance)
    }
    return [...hits].sort((a, b) => a[1] - b[1]).map(([key]) => key)
  }
  function hit(x: number, y: number) {
    const dist = (d: Dot) => Math.hypot(d.x - x, d.y - y)
    return dots
      .filter((d) => dist(d) <= Math.max(d.r, 9))
      .sort((a, b) => dist(a) - dist(b))
      .map((d) => d.node)
  }
  function sprite(n: Item, r: number, dpr: number) {
    const size = Math.ceil((r + 2) * dpr) * 2
    const cached = cache.get(n.id)
    if (cached?.width === size) return cached
    const img = document.createElement('canvas')
    img.width = img.height = size
    const g = img.getContext('2d')!
    g.translate(size / 2, size / 2)
    g.scale(dpr, dpr)
    const radius = size / 2 / dpr - 2
    const origin = showMarks ? (owner ?? n.folderMark ?? (!depth && n.id.startsWith('project:') ? n.id : undefined)) : undefined
    paintItem(g, n, radius, showMarks, origin, depth)
    cache.set(n.id, img)
    return img
  }
  function render(
    ctx: CanvasRenderingContext2D,
    c: Camera,
    w: number,
    h: number,
    dpr: number,
    selected: string,
    hovered: string,
    layer: number,
    progress: number,
    trail: string[] = [],
    backdrop = false,
    focusEdges?: ReadonlySet<string>,
    edgeHighlight?: string,
    marked?: ReadonlySet<string>,
    rings = false,
  ) {
    segments.length = 0
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (depth) {
      ctx.fillStyle = 'rgba(255,255,255,.935)'
      ctx.fillRect(0, 0, w, h)
    } else ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.translate(w / 2, h / 2)
    const visible = (n: Item) => layer < 0 || n.layer === layer
    const p = (point: Point) => project(point, c)
    const marks = marked?.size ? marked : undefined
    const filter = !depth && focusEdges !== undefined
    const active = marks ? '' : depth || filter ? selected || hovered : hovered || selected
    const endpoints = new Set<string>()
    const dim = filter || Boolean(active || edgeHighlight || marks)
    const near = marks ? new Set(marks) : new Set(filter ? [selected] : [active, ...trail])
    const highlighted = edges.map(({ from, to, kind }) => {
      if (marks) return false
      if (edgeHighlight && kind !== 'mention' && from + '→' + to === edgeHighlight) {
        endpoints.add(from)
        endpoints.add(to)
        near.add(from)
        near.add(to)
        return true
      }
      const lit = filter
        ? focusEdges.has(from + '→' + to)
        : active === from ||
          active === to ||
          trail.some(
            (v, j) =>
              j > 0 && ((v === from && trail[j - 1] === to) || (v === to && trail[j - 1] === from)),
          )
      if (lit) {
        near.add(from)
        near.add(to)
      }
      return lit
    })
    const path = (points: Point[], color: string, width: number, fraction = 1, key?: string) => {
      ctx.beginPath()
      const first = p(points[0])
      ctx.moveTo(first.x, first.y)
      for (let i = 1; i < points.length; i++) {
        const t = clamp(fraction * (points.length - 1) - i + 1, 0, 1)
        if (!t) break
        const a = p(points[i - 1]),
          b = p(points[i])
        const dx = (b.x - a.x) * t,
          dy = (b.y - a.y) * t
        ctx.lineTo(a.x + dx, a.y + dy)
        if (key && (dx || dy)) segments.push({ key, x: a.x, y: a.y, dx, dy })
      }
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.stroke()
    }

    // Open corners delimit membership. Only solid routes join entities.
    groups.forEach((group, i) => {
      if (!group.length || group[0].group === 'python') return
      if (!visible(group[0])) return
      const xs = group.map((n) => n.x),
        ys = group.map((n) => n.y),
        z = group[0].z
      const x0 = Math.min(...xs) - 22,
        x1 = Math.max(...xs) + 22
      const y0 = Math.min(...ys) - 22,
        y1 = Math.max(...ys) + 22
      ctx.globalAlpha = progress * (dim && !group.some((n) => near.has(n.id)) ? 0.09 : 0.52)
      for (const x of [x0, x1])
        for (const y of [y0, y1]) {
          const dx = x === x0 ? 1 : -1,
            dy = y === y0 ? 1 : -1
          path(
            [
              { x: x + dx * 32, y, z },
              { x, y, z },
              { x, y: y + dy * 32, z },
            ],
            ink[i % 4],
            0.8,
          )
          for (let j = 0; j < 4; j++) {
            const a = x + dx * (j * 6 + 3),
              b = y + dy * 3
            path(
              [
                { x: a, y: b, z },
                { x: a, y: b + dy * 3, z },
              ],
              ink[3],
              0.7,
            )
          }
        }
    })

    // Short folding construction marks belong to one glyph only. They never
    // bridge the gap to another project or represent a network connection.
    items.forEach((n, i) => {
      if (depth || carpet || n.layer !== 2 || !visible(n)) return
      const t = clamp(progress * 3.8 - i / items.length, 0, 1)
      const z = n.z - (12 + ((i * 17) % 58)) * t
      const dx = (i % 2 ? 1 : -1) * (5 + (i % 11))
      const end = { x: n.x + dx, y: n.y + dx / 2, z }
      ctx.globalAlpha = t * (dim && !near.has(n.id) ? 0.08 : 0.61)
      path([n, { ...n, z }, { ...n, x: end.x, z }, end], ink[i % 4], 0.55)
      path(
        [
          { ...end, x: end.x - 2 },
          { ...end, x: end.x + 2 },
        ],
        ink[3],
        0.7,
      )
      path(
        [
          { ...end, y: end.y - 2 },
          { ...end, y: end.y + 2 },
        ],
        ink[3],
        0.7,
      )
    })
    edges.forEach(({ from, to, kind }, i) => {
      const a = byId.get(from),
        b = byId.get(to)
      if (!a || !b || !visible(a) || !visible(b)) return
      const lit = highlighted[i]
      ctx.globalAlpha = dim ? (lit ? 1 : 0.09) : 0.72
      if (!depth && a.layer === 2 && b.layer === 2) {
        const route = projectRoute(a, b, i)
        const key =
          !marks && kind !== 'mention' && !backdrop && (!filter || lit) ? from + '→' + to : undefined
        const hot = Boolean(key && edgeHighlight === key)
        const color = hot ? accent : ink[i % 4]
        const growth = clamp((progress - 0.54) * 3.25 - (i % 7) / 14, 0, 1)
        if (kind === 'mention') ctx.setLineDash([2, 4])
        path(route, color, hot ? 2.8 : lit ? 1.5 : 0.78, growth, key)
        ctx.setLineDash([])
        if (growth === 1) {
          const projected = route.map(p)
          projectArrow(ctx, projected, clamp(c.scale * 16, 4, 105) + 3, color)
          if (showMarks && key && from !== to && from.startsWith('project:') && to.startsWith('project:')
              && (hot || lit || (!dim && c.scale >= .92))) {
            // Stay on the existing route. Never add a hit target or cover an arrow.
            const [span] = projected.slice(2, 5).map((q, j) => {
              const next = projected[j + 3]
              return { q, next, length: Math.hypot(next.x - q.x, next.y - q.y) }
            }).sort((x, y) => y.length - x.length)
            const radius = Math.min(hot || lit ? 14 : 9, span.length / 4)
            if (radius >= 5) {
              const { q, next } = span
              ctx.save()
              ctx.translate((q.x + next.x) / 2, (q.y + next.y) / 2)
              ctx.rotate(Math.atan2(next.y - q.y, next.x - q.x))
              ctx.lineWidth = hot || lit ? 1.6 : 1
              braid(from, to, radius).forEach((strand, k) => {
                ctx.strokeStyle = ink[k]
                strokePath(ctx, strand)
              })
              ctx.restore()
            }
          }
        }
        return
      }
      const x = a.x + (b.x - a.x) * (0.25 + 0.1 * (i % 6))
      if (kind === 'mention') ctx.setLineDash([2, 4])
      // Fan out the tips near a Python module so consumers never share
      // one final horizontal segment. Split opposite edges in a cycle.
      const cyclic = kind === 'python' && edges.some((e) => e.from === to && e.to === from)
      const bend = cyclic ? (a.x < b.x ? 26 : -26) : 0
      const route =
        kind === 'python'
          ? [a, { x: a.x * 0.5 + b.x * 0.5, y: (a.y + b.y) * 0.5 + bend, z: a.z }, b]
          : [a, { ...a, x }, { ...a, x, z: b.z }, { ...b, x }, b]
      path(route, ink[i % 4], lit ? 1.65 : 0.8, clamp((progress - 0.55) * 3.5 - (i % 7) / 14, 0, 1))
      ctx.setLineDash([])
      if (depth && progress > 0.9) {
        // Orient the arrow along the final non-degenerate segment.
        const tip = p(b)
        const points = route.slice(0, -1).reverse().map(p)
        const prev = points.find((q) => Math.hypot(tip.x - q.x, tip.y - q.y) > 2)
        if (prev) {
          const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x)
          const length = Math.hypot(tip.x - prev.x, tip.y - prev.y)
          const offset = Math.min(length * 0.55, clamp(c.scale * 19, 6, 106) + 4)
          ctx.save()
          ctx.translate(tip.x, tip.y)
          ctx.rotate(angle)
          ctx.fillStyle = ink[i % 4]
          ctx.beginPath()
          ctx.moveTo(-offset, 0)
          ctx.lineTo(-offset - 8, -4)
          ctx.lineTo(-offset - 8, 4)
          ctx.fill()
          ctx.restore()
        }
      }
    })

    dots = []
    const boxes: { x: number; y: number; w: number }[] = []
    for (const [i, n] of items.entries()) {
      if (!visible(n)) continue
      const { x, y } = p(n)
      const t = clamp(progress * 3.8 - i / items.length, 0, 1)
      const r = clamp(c.scale * [23, 19, 16][n.layer], 4, 105) * t
      if (r < 1 || Math.abs(x) > w / 2 + r || Math.abs(y) > h / 2 + r) continue
      dots.push({ x, y, r, node: n })
      ctx.globalAlpha = t * (dim ? (near.has(n.id) ? 1 : 0.21) : n.freshness ?? 1)
      const img = sprite(n, r, dpr)
      const s = img.width / dpr
      ctx.drawImage(img, x - s / 2, y - s / 2, s, s)
      if (marks ? marks.has(n.id) : endpoints.has(n.id) || n.id === selected || n.id === hovered) {
        ctx.strokeStyle = endpoints.has(n.id) ? accent : '#273b64'
        ctx.lineWidth = endpoints.has(n.id) ? 2 : 1
        ctx.beginPath()
        ctx.arc(x, y, r + 5, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    if (backdrop) {
      ctx.restore()
      return
    }
    ctx.font = '11px Consolas, monospace'
    const priority = (d: Dot) => rings && d.node.id===hovered ? 3 : (endpoints.has(d.node.id) ? 2 : Number(d.node.id === active))
    for (const { x, y, r, node } of [...dots].sort((a, b) => priority(b) - priority(a))) {
      if (marks && !marks.has(node.id)) continue
      const endpoint = endpoints.has(node.id)
      const focus =
        Boolean(marks) || endpoint || node.id === active || ((depth || filter) && node.id === hovered)
      if (
        !focus &&
        (filter ? !near.has(node.id) : (!depth && c.scale < 2.4) || (active && !near.has(node.id)))
      )
        continue
      const label =
        depth && !focus && node.label.length > 20 ? node.label.slice(0, 17) + '…' : node.label
      const width = ctx.measureText(label).width + 10
      const center = clamp(x - width / 2, -w / 2, w / 2 - width)
      const radius = rings ? Math.max(r,17) : r
      const candidates = [{ left: center, top: y + radius + 7 }]
      if (marks || filter || endpoint)
        candidates.push(
          { left: center, top: y - radius - 24 },
          { left: x + radius + 7, top: y - 8 },
          { left: x - radius - width - 7, top: y - 8 },
        )
      const place = candidates.find(({ left, top }) => {
        if (
          (marks || filter || endpoint) &&
          (left < -w / 2 || left + width > w / 2 || top < -h / 2 || top + 17 > h / 2)
        )
          return false
        if (boxes.some((b) => Math.abs(b.y - top) < 17 && left < b.x + b.w && left + width > b.x))
          return false
        if (rings && node.id!==hovered && dots.some(d=>marks?.has(d.node.id) &&
            d.x+20>left && d.x-20<left+width && d.y+20>top && d.y-20<top+17)) return false
        if ((!depth && !filter) || focus) return true
        return !dots.some(
          (d) =>
            d.node !== node &&
            (!filter || near.has(d.node.id)) &&
            d.x + d.r > left &&
            d.x - d.r < left + width &&
            d.y + d.r > top &&
            d.y - d.r < top + 17,
        )
      })
      if (!place) continue
      const { left, top } = place
      boxes.push({ x: left, y: top, w: width })
      ctx.globalAlpha = 0.96
      ctx.fillStyle = endpoint ? accent : focus ? '#202534' : 'white'
      ctx.fillRect(left, top, width, 17)
      ctx.fillStyle = focus ? 'white' : node.external ? '#a3133c' : '#222537'
      ctx.fillText(label, left + 5, top + 12)
    }
    ctx.restore()
  }
  return { render, hit, hitEdges }
}
